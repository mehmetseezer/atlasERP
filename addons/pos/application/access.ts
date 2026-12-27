/** Kasada kim ne yapabilir: mağaza üyeliği, yönetici PIN'i ve tek kullanımlık onay (Modül Kitapçığı pos, iş kuralları 2, 6, 9). */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { AuthorizationError, ConflictError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { RequestApproval, SetCashierPin, type ApprovalPurpose, type ApprovalResult } from '../contracts/index.ts'
import { SELL, type PosDeps } from './deps.ts'
import type { RegisterRow } from './register.ts'
import type { StoreRow } from './store.ts'
import type { PosTables } from './tables.ts'

const PIN = /^\d{4,8}$/
const MAX_FAILURES = 5
const LOCK_MS = 15 * 60_000
const APPROVAL_MS = 10 * 60_000

export type ReadContext = Pick<HandlerContext, 'principal' | 'can' | 'now'>

export interface Membership {
  readonly role: 'cashier' | 'manager'
  /** Yüzde; boşsa mağaza ayarı geçerlidir */
  readonly discountLimit: string | null
}

/** Mağaza müdürü, kasiyer kaydı olmasa da yöneticidir. */
export async function membershipOf(t: PosTables, store: StoreRow, userId: string | null | undefined): Promise<Membership | undefined> {
  if (!userId) return undefined
  const row = await t.cashiers.findOne({ store_id: store.id, user_id: userId })
  if (store.manager_id === userId) return { role: 'manager', discountLimit: row?.discount_limit ?? null }
  return row && { role: row.role === 'manager' ? 'manager' : 'cashier', discountLimit: row.discount_limit }
}

export interface Station {
  readonly register: RegisterRow
  readonly store: StoreRow
  readonly member: Membership
}
/** Kasa, mağazası ve kullanıcının oradaki yetkisi; mağazada tanımlı olmayan kullanıcı kasayı kullanamaz. */
export async function stationOf(t: PosTables, ctx: ReadContext, registerId: string): Promise<Station> {
  const register = await t.registers.findOne({ id: registerId })
  if (!register) throw new NotFoundError(__('Kasa bulunamadı.'))
  const store = (await t.stores.findOne({ id: register.store_id }))!
  const member = await membershipOf(t, store, ctx.principal?.userId)
  if (!member) throw new AuthorizationError(__('{name} mağazasında kasiyer olarak tanımlı değilsiniz.', { name: store.name }))
  return { register, store, member }
}

/** Kullanıcının kasiyer, yönetici ya da müdür olduğu mağazalar */
export async function storesOf(t: PosTables, userId: string | null | undefined): Promise<Set<string>> {
  if (!userId) return new Set()
  const [members, led] = await Promise.all([t.cashiers.find({ user_id: userId }), t.stores.find({ manager_id: userId })])
  return new Set([...members.map((m) => m.store_id), ...led.map((s) => s.id)])
}

const derive = (pin: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scrypt(pin, salt, 32, (error, key) => (error ? reject(error) : resolve(key))))
async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}:${(await derive(pin, salt)).toString('base64')}`
}
async function matches(pin: string, hash: string): Promise<boolean> {
  const [salt = '', key = ''] = hash.split(':')
  return timingSafeEqual(await derive(pin, Buffer.from(salt, 'base64')), Buffer.from(key, 'base64'))
}

/** Onayı kullanır; onaylayan yöneticinin kullanıcı kimliğini döner. Yöneticinin kendi işlemi onay istemez. */
export async function useApproval(t: PosTables, ctx: HandlerContext, station: Station, purpose: ApprovalPurpose, approvalId: string | undefined, reason: string): Promise<string> {
  const me = ctx.principal?.userId ?? ''
  if (station.member.role === 'manager') return me
  if (!approvalId) throw new ValidationError(__('{reason} Mağaza yöneticisinin PIN onayı gerekir.', { reason }), [{ path: 'approvalId', message: __('yönetici onayı gerekir') }])
  const a = await t.approvals.lockForUpdate({ id: approvalId })
  const now = ctx.now().toISOString()
  if (!a || a.store_id !== station.store.id || a.purpose !== purpose || a.requested_by !== me || a.used_at || a.expires_at < now)
    throw new ConflictError(__('Yönetici onayının süresi doldu ya da kullanıldı; yeniden onay isteyin.'))
  await t.approvals.update({ id: a.id }, { used_at: now })
  return a.manager_user_id
}

export function accessCommandHandlers({ t }: PosDeps) {
  const request: CommandHandlerRegistration<{ registerId: string; managerId: string; pin: string; purpose: ApprovalPurpose }, ApprovalResult> = {
    command: RequestApproval,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const value = {
        registerId: r.text('registerId', { required: true, pattern: ID }) ?? '',
        managerId: r.text('managerId', { required: true, pattern: ID, patternMessage: __('yönetici seçin') }) ?? '',
        pin: r.text('pin', { required: true, pattern: PIN, patternMessage: __('4-8 haneli PIN') }) ?? '',
        purpose: (r.text('purpose', { required: true, pattern: /^(discount|return|difference)$/ }) ?? '') as ApprovalPurpose,
      }
      r.done()
      return value
    },
    async handle({ registerId, managerId, pin, purpose }, ctx) {
      const { store } = await stationOf(t, ctx, registerId)
      const manager = await t.cashiers.findOne({ id: managerId, store_id: store.id, role: 'manager' })
      const secret = manager && (await t.cashierPins.lockForUpdate({ id: manager.id }))
      if (!manager || !secret) return { approved: false, message: __('Seçilen yöneticinin PIN’i tanımlı değil.') }
      const now = ctx.now()
      if (secret.locked_until > now.toISOString()) return { approved: false, message: __('Çok sayıda yanlış deneme yapıldı; PIN kısa süre kilitlendi.') }
      ctx.audit.resource('pos.cashier', manager.id)
      if (!(await matches(pin, secret.hash))) {
        const failures = secret.failures + 1
        const locked = failures >= MAX_FAILURES
        await t.cashierPins.update(
          { id: manager.id },
          { failures: locked ? 0 : failures, locked_until: locked ? new Date(now.getTime() + LOCK_MS).toISOString() : '', updated_at: now.toISOString() }
        )
        return { approved: false, message: locked ? __('PIN yanlış; 15 dakika kilitlendi.') : __('PIN yanlış; {failures} deneme hakkı kaldı.', { failures: MAX_FAILURES - failures }) }
      }
      await t.cashierPins.update({ id: manager.id }, { failures: 0, locked_until: '', updated_at: now.toISOString() })
      const id = ctx.newId()
      await t.approvals.insert({
        id,
        company_id: ctx.companyId!,
        store_id: store.id,
        purpose,
        manager_user_id: manager.user_id,
        requested_by: ctx.principal?.userId ?? '',
        expires_at: new Date(now.getTime() + APPROVAL_MS).toISOString(),
        used_at: '',
      })
      return { approved: true, approvalId: id }
    },
  }
  const setPin: CommandHandlerRegistration<{ id: string; pin: string }, void> = {
    command: SetCashierPin,
    access: { permission: 'pos.cashier.set-pin' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const pin = r.text('pin', { pattern: PIN, patternMessage: __('4-8 rakam') }) ?? ''
      r.done()
      return { id, pin }
    },
    async handle({ id, pin }, ctx) {
      const row = await t.cashiers.lockForUpdate({ id })
      if (!row) throw new NotFoundError(__('Kasiyer yetkisi bulunamadı.'))
      if (pin && row.role !== 'manager') throw new ValidationError(__('Geçersiz girdi'), [{ path: 'pin', message: __('yalnızca yönetici rolündeki kasiyere PIN verilir') }])
      const updated_at = ctx.now().toISOString()
      await t.cashierPins.delete({ id })
      if (pin) await t.cashierPins.insert({ id, company_id: row.company_id, hash: await hashPin(pin), failures: 0, locked_until: '', updated_at })
      await t.cashiers.update({ id }, { has_pin: pin ? 1 : 0, updated_at })
      ctx.audit.resource('pos.cashier', id, { pin: { after: pin ? sourceText('belirlendi') : sourceText('kaldırıldı') } })
    },
  }
  return [request, setPin]
}
