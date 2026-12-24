/** Finans ayarları (Modül Kitapçığı finance, "Ayarlar"): otomatik kapatma, kasa eksi bakiye izni ve faturalama süresi. */
import { ConflictError } from '@atlas/kernel'
import { InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetFinanceSettings, UpdateFinanceSettings, type FinanceSettingsDto } from '../contracts/index.ts'
import type { FinanceDeps } from './deps.ts'

const SETTINGS = { permission: 'finance.settings.manage' } as const

export async function loadSettings(deps: FinanceDeps): Promise<FinanceSettingsDto> {
  const s = await deps.t.settings.findOne({})
  return {
    autoReconcile: s ? s.auto_reconcile === 1 : true,
    allowNegativeCash: s ? s.allow_negative_cash === 1 : false,
    invoiceDueDays: s ? s.invoice_due_days : 7,
    version: s?.version ?? 0,
  }
}

type Input = { autoReconcile?: boolean; allowNegativeCash?: boolean; invoiceDueDays?: number; version: number }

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
      r.done()
      return {
        version,
        ...(autoReconcile === undefined ? {} : { autoReconcile }),
        ...(allowNegativeCash === undefined ? {} : { allowNegativeCash }),
        ...(invoiceDueDays === undefined ? {} : { invoiceDueDays }),
      }
    },
    async handle(input, ctx) {
      const before = await loadSettings(deps)
      if (before.version !== input.version)
        throw new ConflictError('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.')
      const auto = input.autoReconcile ?? before.autoReconcile
      const negative = input.allowNegativeCash ?? before.allowNegativeCash
      const dueDays = input.invoiceDueDays ?? before.invoiceDueDays
      const patch = {
        auto_reconcile: auto ? 1 : 0,
        allow_negative_cash: negative ? 1 : 0,
        invoice_due_days: dueDays,
        updated_at: ctx.now().toISOString(),
      }
      const row = await deps.t.settings.findOne({})
      if (row) await deps.t.settings.updateVersioned({ id: row.id }, input.version, patch)
      else await deps.t.settings.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...patch, version: 1 })
      ctx.audit.resource('finance.settings', ctx.companyId!, {
        autoReconcile: { before: before.autoReconcile, after: auto },
        allowNegativeCash: { before: before.allowNegativeCash, after: negative },
        invoiceDueDays: { before: before.invoiceDueDays, after: dueDays },
      })
      return loadSettings(deps)
    },
  }
  return { queries: [get], commands: [update] }
}
