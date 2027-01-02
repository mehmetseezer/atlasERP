/** Finans ayarları (Modül Kitapçığı finance, "Ayarlar"): otomatik kapatma, kasa eksi bakiye izni, faturalama süresi, çek/senet. */
import { ConflictError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetFinanceSettings, UpdateFinanceSettings, type FinanceSettingsDto } from '../contracts/index.ts'
import type { FinanceDeps } from './deps.ts'
import { readAmount } from './documents.ts'

const SETTINGS = { permission: 'finance.settings.manage' } as const

export async function loadSettings(deps: FinanceDeps): Promise<FinanceSettingsDto> {
  const s = await deps.t.settings.findOne({})
  return {
    autoReconcile: s ? s.auto_reconcile === 1 : true,
    allowNegativeCash: s ? s.allow_negative_cash === 1 : false,
    invoiceDueDays: s ? s.invoice_due_days : 7,
    instrumentsInRisk: s ? s.instruments_in_risk === 1 : true,
    blockOnBounce: s ? s.block_on_bounce === 1 : false,
    instrumentNoticeDays: s ? s.instrument_notice_days : 3,
    instrumentOwnerUserId: s?.instrument_owner_user_id ?? null,
    bankMatchDays: s ? s.bank_match_days : 3,
    bankMatchTolerance: s ? s.bank_match_tolerance : '0.00',
    collectionFollowDays: s ? s.collection_follow_days : 3,
    plannedNoticeDays: s ? s.planned_notice_days : 2,
    collectionOwnerUserId: s?.collection_owner_user_id ?? null,
    version: s?.version ?? 0,
  }
}

type Input = {
  autoReconcile?: boolean
  allowNegativeCash?: boolean
  invoiceDueDays?: number
  instrumentsInRisk?: boolean
  blockOnBounce?: boolean
  instrumentNoticeDays?: number
  instrumentOwnerUserId?: string
  bankMatchDays?: number
  bankMatchTolerance?: string
  collectionFollowDays?: number
  plannedNoticeDays?: number
  collectionOwnerUserId?: string
  version: number
}

export function settingsHandlers(deps: FinanceDeps) {
  const get: QueryHandlerRegistration<Record<string, never>, FinanceSettingsDto> = {
    query: GetFinanceSettings,
    access: SETTINGS,
    handle: () => loadSettings(deps),
  }
  const update: CommandHandlerRegistration<Input, FinanceSettingsDto> = {
    command: UpdateFinanceSettings,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const version = r.int('version', { required: true, min: 0 }) ?? 0
      const autoReconcile = r.bool('autoReconcile')
      const allowNegativeCash = r.bool('allowNegativeCash')
      const invoiceDueDays = r.int('invoiceDueDays', { min: 0, max: 365 })
      const instrumentsInRisk = r.bool('instrumentsInRisk')
      const blockOnBounce = r.bool('blockOnBounce')
      const instrumentNoticeDays = r.int('instrumentNoticeDays', { min: 0, max: 60 })
      const instrumentOwnerUserId = r.text('instrumentOwnerUserId', { pattern: ID })
      const bankMatchDays = r.int('bankMatchDays', { min: 0, max: 60 })
      const bankMatchTolerance = readAmount(r, 'bankMatchTolerance', false)
      const collectionFollowDays = r.int('collectionFollowDays', { min: 1, max: 60 })
      const plannedNoticeDays = r.int('plannedNoticeDays', { min: 0, max: 30 })
      const collectionOwnerUserId = r.text('collectionOwnerUserId', { pattern: ID })
      r.done()
      return {
        version,
        ...(autoReconcile === undefined ? {} : { autoReconcile }),
        ...(allowNegativeCash === undefined ? {} : { allowNegativeCash }),
        ...(invoiceDueDays === undefined ? {} : { invoiceDueDays }),
        ...(instrumentsInRisk === undefined ? {} : { instrumentsInRisk }),
        ...(blockOnBounce === undefined ? {} : { blockOnBounce }),
        ...(instrumentNoticeDays === undefined ? {} : { instrumentNoticeDays }),
        ...(instrumentOwnerUserId === undefined ? {} : { instrumentOwnerUserId }),
        ...(bankMatchDays === undefined ? {} : { bankMatchDays }),
        ...(bankMatchTolerance ? { bankMatchTolerance } : {}),
        ...(collectionFollowDays === undefined ? {} : { collectionFollowDays }),
        ...(plannedNoticeDays === undefined ? {} : { plannedNoticeDays }),
        ...(collectionOwnerUserId === undefined ? {} : { collectionOwnerUserId }),
      }
    },
    async handle(input, ctx) {
      const before = await loadSettings(deps)
      if (before.version !== input.version)
        throw new ConflictError(__('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.'))
      const auto = input.autoReconcile ?? before.autoReconcile
      const negative = input.allowNegativeCash ?? before.allowNegativeCash
      const dueDays = input.invoiceDueDays ?? before.invoiceDueDays
      const inRisk = input.instrumentsInRisk ?? before.instrumentsInRisk
      const block = input.blockOnBounce ?? before.blockOnBounce
      const noticeDays = input.instrumentNoticeDays ?? before.instrumentNoticeDays
      const owner = input.instrumentOwnerUserId === undefined ? before.instrumentOwnerUserId : input.instrumentOwnerUserId || null
      const collector = input.collectionOwnerUserId === undefined ? before.collectionOwnerUserId : input.collectionOwnerUserId || null
      const unknown = async (id: string | null, old: string | null) => !!id && id !== old && !(await deps.refs.users()).some((u) => u.id === id)
      const issues = [
        ...((await unknown(owner, before.instrumentOwnerUserId)) ? ['instrumentOwnerUserId'] : []),
        ...((await unknown(collector, before.collectionOwnerUserId)) ? ['collectionOwnerUserId'] : []),
      ].map((path) => ({ path, message: __('kullanıcı bulunamadı') }))
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const followDays = input.collectionFollowDays ?? before.collectionFollowDays
      const plannedDays = input.plannedNoticeDays ?? before.plannedNoticeDays
      const matchDays = input.bankMatchDays ?? before.bankMatchDays
      const matchTolerance = input.bankMatchTolerance ?? before.bankMatchTolerance
      const patch = {
        auto_reconcile: auto ? 1 : 0,
        allow_negative_cash: negative ? 1 : 0,
        invoice_due_days: dueDays,
        instruments_in_risk: inRisk ? 1 : 0,
        block_on_bounce: block ? 1 : 0,
        instrument_notice_days: noticeDays,
        instrument_owner_user_id: owner,
        bank_match_days: matchDays,
        bank_match_tolerance: matchTolerance,
        collection_follow_days: followDays,
        planned_notice_days: plannedDays,
        collection_owner_user_id: collector,
        updated_at: ctx.now().toISOString(),
      }
      const row = await deps.t.settings.findOne({})
      if (row) await deps.t.settings.updateVersioned({ id: row.id }, input.version, patch)
      else await deps.t.settings.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...patch, version: 1 })
      ctx.audit.resource('finance.settings', ctx.companyId!, {
        autoReconcile: { before: before.autoReconcile, after: auto },
        allowNegativeCash: { before: before.allowNegativeCash, after: negative },
        invoiceDueDays: { before: before.invoiceDueDays, after: dueDays },
        instrumentsInRisk: { before: before.instrumentsInRisk, after: inRisk },
        blockOnBounce: { before: before.blockOnBounce, after: block },
        instrumentNoticeDays: { before: before.instrumentNoticeDays, after: noticeDays },
        instrumentOwnerUserId: { before: before.instrumentOwnerUserId, after: owner },
        bankMatchDays: { before: before.bankMatchDays, after: matchDays },
        bankMatchTolerance: { before: before.bankMatchTolerance, after: matchTolerance },
        collectionFollowDays: { before: before.collectionFollowDays, after: followDays },
        plannedNoticeDays: { before: before.plannedNoticeDays, after: plannedDays },
        collectionOwnerUserId: { before: before.collectionOwnerUserId, after: collector },
      })
      return loadSettings(deps)
    },
  }
  return { queries: [get], commands: [update] }
}
