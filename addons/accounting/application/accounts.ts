/** Hesap planı (Modül Kitapçığı accounting, "Varlıklar" ve iş kuralı 2). */
import { ConflictError, DomainError, NotFoundError, __ } from '@atlas/kernel'
import type { CommandHandlerRegistration, InputReader, QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreateAccount,
  DeleteAccount,
  GetAccount,
  ListAccounts,
  UpdateAccount,
  type AccountDto,
  type AccountInput,
} from '../contracts/index.ts'
import { ACCOUNT_CODE, chartTemplate, costSetIssue, levelOf, parentCodeOf, type CostSet } from '../domain/chart.ts'
import { ACCOUNT_RESOURCE, failOn, readId, readRef, validator, type AccountingDeps, type Ctx, type Ref } from './deps.ts'
import type { AccountRow } from './rows.ts'

const READ = { permission: 'accounting.account.read' } as const
const MANAGE = { permission: 'accounting.account.manage' } as const

const toAccount = (r: AccountRow): AccountDto => ({
  id: r.id,
  code: r.code,
  name: r.name,
  parentId: r.parent_id,
  level: r.level,
  type: r.type,
  normalBalance: r.normal_balance,
  isPostable: r.is_postable === 1,
  isSystem: r.is_system === 1,
  requiresPartner: r.requires_partner === 1,
  requiresCostCenter: r.requires_cost_center === 1,
  currencyCode: r.currency_code,
  isActive: r.is_active === 1,
  version: r.version,
})

/** Tek Düzen Hesap Planı'nı şirkete yükler; plan zaten varsa dokunmaz. */
export async function loadChart(deps: AccountingDeps, ctx: Ctx): Promise<void> {
  if (await deps.t.accounts.count({})) return
  const now = ctx.now().toISOString()
  const ids = new Map<string, string>()
  for (const a of chartTemplate()) {
    const id = ctx.newId()
    ids.set(a.code, id)
    await deps.t.accounts.insert({
      id,
      company_id: ctx.companyId!,
      code: a.code,
      name: a.name,
      parent_id: a.parentCode ? ids.get(a.parentCode)! : null,
      level: a.level,
      type: a.type,
      normal_balance: a.normalBalance,
      is_postable: a.isPostable ? 1 : 0,
      is_system: 1,
      requires_partner: a.requiresPartner ? 1 : 0,
      requires_cost_center: 0,
      currency_code: null,
      is_active: 1,
      version: 1,
      created_at: now,
      updated_at: now,
    })
  }
}

/** Hesabın kayıt almasına engel olan sorun. */
export function accountIssue(a: AccountRow | undefined, costSet: CostSet): string | undefined {
  if (!a) return __('hesap bulunamadı')
  if (!a.is_active) return __('pasif hesaba kayıt yapılamaz')
  if (!a.is_postable)
    return a.level < 3 ? __('grup hesabına kayıt yapılamaz') : __('alt hesabı olan hesaba kayıt yapılamaz; alt hesabı seçin')
  return costSetIssue(a.code, costSet)
}

type Fields = { name: string; requiresPartner?: boolean; requiresCostCenter?: boolean; currencyCode?: string; isActive?: boolean }
function readFields(r: InputReader): Fields {
  const requiresPartner = r.bool('requiresPartner')
  const requiresCostCenter = r.bool('requiresCostCenter')
  const isActive = r.bool('isActive')
  const currencyCode = r.text('currencyCode', { pattern: /^[A-Z]{3}$/ })
  return {
    name: r.text('name', { required: true, max: 150 }) ?? '',
    ...(requiresPartner === undefined ? {} : { requiresPartner }),
    ...(requiresCostCenter === undefined ? {} : { requiresCostCenter }),
    ...(isActive === undefined ? {} : { isActive }),
    ...(currencyCode === undefined ? {} : { currencyCode }),
  }
}

async function checkCurrency(deps: AccountingDeps, code: string | undefined) {
  if (code && !(await deps.refs.currencies()).includes(code))
    failOn([{ path: 'currencyCode', message: __('tanımlı bir para birimi değil') }])
}

async function load(deps: AccountingDeps, id: string): Promise<AccountRow> {
  const row = await deps.t.accounts.findOne({ id })
  if (!row) throw new NotFoundError(__('Hesap bulunamadı.'))
  return row
}

export function accountHandlers(deps: AccountingDeps) {
  const list: QueryHandlerRegistration<{ postableOnly?: boolean; includeInactive?: boolean }, AccountDto[]> = {
    query: ListAccounts,
    access: READ,
    validate: validator((r) => ({
      postableOnly: r.bool('postableOnly') ?? false,
      includeInactive: r.bool('includeInactive') ?? false,
    })),
    async handle(input) {
      const where: Partial<AccountRow> = {}
      if (input.postableOnly) where.is_postable = 1
      if (!input.includeInactive) where.is_active = 1
      return (await deps.t.accounts.find(where, { orderBy: [['code', 'asc']] })).map(toAccount)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AccountDto & { hasEntries: boolean }> = {
    query: GetAccount,
    access: READ,
    validate: validator(readId),
    async handle({ id }) {
      const row = await load(deps, id)
      return { ...toAccount(row), hasEntries: (await deps.t.lines.count({ account_id: id })) > 0 }
    },
  }
  const create: CommandHandlerRegistration<AccountInput & { code: string }, AccountDto> = {
    command: CreateAccount,
    access: MANAGE,
    validate: validator((r) => ({
      code:
        r.text('code', {
          required: true,
          pattern: ACCOUNT_CODE,
          patternMessage: __('102, 102.01 veya 102.01.0001 biçiminde olmalı'),
        }) ?? '',
      ...readFields(r),
    })),
    async handle(input, ctx) {
      await checkCurrency(deps, input.currencyCode)
      if (await deps.t.accounts.findOne({ code: input.code }))
        failOn([{ path: 'code', message: __('bu kodda bir hesap zaten var') }])
      const parentCode = parentCodeOf(input.code)!
      const parent = await deps.t.accounts.lockForUpdate({ code: parentCode })
      if (!parent) failOn([{ path: 'code', message: __('üst hesap {parentCode} yok; önce onu açın', { parentCode }) }])
      const p = parent!
      if (!p.is_active) failOn([{ path: 'code', message: __('üst hesap {parentCode} pasif', { parentCode }) }])
      if (await deps.t.lines.count({ account_id: p.id }))
        throw new DomainError(
          __('{code} hesabında fiş satırı var; alt hesap açılırsa bu kayıtlar üst hesapta kalır. Önce kayıtları başka hesaba aktarın.', { code: p.code })
        )
      const now = ctx.now().toISOString()
      const row: AccountRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        code: input.code,
        name: input.name,
        parent_id: p.id,
        level: levelOf(input.code),
        type: p.type,
        normal_balance: p.normal_balance,
        is_postable: levelOf(input.code) >= 3 ? 1 : 0,
        is_system: 0,
        requires_partner: (input.requiresPartner ?? p.requires_partner === 1) ? 1 : 0,
        requires_cost_center: (input.requiresCostCenter ?? p.requires_cost_center === 1) ? 1 : 0,
        currency_code: input.currencyCode || p.currency_code,
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.accounts.insert(row)
      if (p.is_postable) await deps.t.accounts.update({ id: p.id }, { is_postable: 0, updated_at: now })
      ctx.audit.resource(ACCOUNT_RESOURCE, row.id, { code: { after: row.code }, name: { after: row.name } })
      return toAccount(row)
    },
  }
  const update: CommandHandlerRegistration<AccountInput & Ref, AccountDto> = {
    command: UpdateAccount,
    access: MANAGE,
    validate: validator((r) => ({ ...readRef(r), ...readFields(r) })),
    async handle(input, ctx) {
      const row = await load(deps, input.id)
      await checkCurrency(deps, input.currencyCode)
      const currency = input.currencyCode === undefined ? row.currency_code : input.currencyCode || null
      if (currency !== row.currency_code && (await deps.t.lines.count({ account_id: row.id })))
        failOn([{ path: 'currencyCode', message: __('fişlerde kullanılan hesabın para birimi değiştirilemez') }])
      const active = input.isActive ?? row.is_active === 1
      if (!active && row.is_active && (await deps.t.accounts.count({ parent_id: row.id, is_active: 1 })))
        throw new DomainError(__('Etkin alt hesabı olan hesap pasife alınamaz; önce alt hesapları pasife alın.'))
      if (active && !row.is_active && row.parent_id && !(await load(deps, row.parent_id)).is_active)
        throw new DomainError(__('Üst hesap pasif; önce onu etkinleştirin.'))
      const patch = {
        name: input.name,
        requires_partner: (input.requiresPartner ?? row.requires_partner === 1) ? 1 : 0,
        requires_cost_center: (input.requiresCostCenter ?? row.requires_cost_center === 1) ? 1 : 0,
        currency_code: currency,
        is_active: active ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      await deps.t.accounts.updateVersioned({ id: row.id }, input.version, patch)
      ctx.audit.resource(ACCOUNT_RESOURCE, row.id, {
        name: { before: row.name, after: patch.name },
        requiresPartner: { before: row.requires_partner === 1, after: patch.requires_partner === 1 },
        requiresCostCenter: { before: row.requires_cost_center === 1, after: patch.requires_cost_center === 1 },
        currencyCode: { before: row.currency_code, after: currency },
        isActive: { before: row.is_active === 1, after: active },
      })
      return toAccount(await load(deps, row.id))
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteAccount,
    access: MANAGE,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const row = await load(deps, id)
      if (row.is_system)
        throw new ConflictError(__('Tek Düzen Hesap Planı hesabı silinemez; kullanılmayacaksa pasife alın.'))
      if (await deps.t.accounts.count({ parent_id: id }))
        throw new ConflictError(__('Alt hesabı olan hesap silinemez; önce alt hesapları silin.'))
      if (await deps.t.lines.count({ account_id: id }))
        throw new ConflictError(__('Fişlerde kullanılan hesap silinemez; pasife alın.'))
      if (await deps.t.rules.count({ account_id: id }))
        throw new ConflictError(__('Hesap belirleme kuralında kullanılan hesap silinemez; önce kuralı değiştirin.'))
      if (
        (await deps.t.settings.count({ vat_payable_account_id: id })) ||
        (await deps.t.settings.count({ vat_carried_account_id: id }))
      )
        throw new ConflictError(__('Muhasebe parametrelerinde seçili hesap silinemez; önce parametreyi değiştirin.'))
      await deps.t.accounts.delete({ id })
      const parent = await load(deps, row.parent_id!)
      if (parent.level >= 3 && !(await deps.t.accounts.count({ parent_id: parent.id })))
        await deps.t.accounts.update({ id: parent.id }, { is_postable: 1, updated_at: ctx.now().toISOString() })
      ctx.audit.resource(ACCOUNT_RESOURCE, id, { code: { before: row.code }, name: { before: row.name } })
    },
  }
  return { queries: [list, get], commands: [create, update, remove] }
}
