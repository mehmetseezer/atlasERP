/** Muhasebe parametreleri (Modül Kitapçığı accounting, "Ayarlar"): elle fiş onay eşiği, KDV mahsubu hesapları ve vergi karşılığı oranı. */
import { ConflictError, __ } from '@atlas/kernel'
import type { CommandHandlerRegistration, InputIssue, QueryHandlerRegistration } from '@atlas/sdk'
import { GetAccountingSettings, GetSettingsLookups, UpdateAccountingSettings, type AccountingSettingsDto } from '../contracts/index.ts'
import { isUnder, local } from '../domain/ledger.ts'
import { E_LEDGER_MODES, TAXPAYER_TYPES, WITHHOLDING_FREQUENCIES } from '../domain/tax-calendar.ts'
import { CARRIED_VAT, TAXES_PAYABLE } from '../domain/vat-offset.ts'
import { SETTINGS_RESOURCE, failOn, validator, type AccountingDeps } from './deps.ts'

const SETTINGS = { permission: 'accounting.settings.manage' } as const

export async function loadSettings(deps: AccountingDeps): Promise<AccountingSettingsDto> {
  const s = await deps.t.settings.findOne({})
  const code = async (id: string | null | undefined, fallback: string) =>
    id ? (await deps.t.accounts.findOne({ id }))!.code : fallback
  return {
    approvalThreshold: s?.approval_threshold ?? '',
    vatPayableAccountCode: await code(s?.vat_payable_account_id, TAXES_PAYABLE),
    vatCarriedAccountCode: await code(s?.vat_carried_account_id, CARRIED_VAT),
    taxRate: s?.tax_rate ?? '',
    taxpayerType: s?.taxpayer_type ?? 'corporate',
    withholdingFrequency: s?.withholding_frequency ?? 'monthly',
    eLedger: s?.e_ledger ?? 'none',
    taxTrackingStart: s?.tax_tracking_start ?? '',
    taxNoticeDays: s?.tax_notice_days ?? 3,
    responsibleUserId: s?.responsible_user_id ?? '',
    version: s?.version ?? 0,
  }
}

type Input = Partial<Omit<AccountingSettingsDto, 'version'>> & { version: number }
const ACCOUNTS = [
  ['vatPayableAccountCode', TAXES_PAYABLE],
  ['vatCarriedAccountCode', CARRIED_VAT],
] as const

export function settingsHandlers(deps: AccountingDeps) {
  const get: QueryHandlerRegistration<Record<string, never>, AccountingSettingsDto> = {
    query: GetAccountingSettings,
    access: SETTINGS,
    handle: () => loadSettings(deps),
  }
  const update: CommandHandlerRegistration<Input, AccountingSettingsDto> = {
    command: UpdateAccountingSettings,
    access: SETTINGS,
    validate: validator((r) => {
      const threshold = r.text('approvalThreshold', {
        pattern: /^(?:\d{1,12}(?:[.,]\d{1,2})?)?$/,
        patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar'),
      })
      const taxRate = r.text('taxRate', {
        pattern: /^(?:\d{1,2}(?:[.,]\d{1,2})?)?$/,
        patternMessage: __('0–99,99 arası yüzde'),
      })
      const payable = r.text('vatPayableAccountCode', { max: 40 })
      const carried = r.text('vatCarriedAccountCode', { max: 40 })
      const choice = <T extends string>(key: string, values: readonly T[]) => {
        const v = r.text(key)
        if (v && !(values as readonly string[]).includes(v)) r.issues.push({ path: key, message: __('geçersiz seçim') })
        return v as T | undefined
      }
      const taxpayerType = choice('taxpayerType', TAXPAYER_TYPES)
      const withholdingFrequency = choice('withholdingFrequency', WITHHOLDING_FREQUENCIES)
      const eLedger = choice('eLedger', E_LEDGER_MODES)
      const taxTrackingStart = r.text('taxTrackingStart', { pattern: /^(?:20\d{2}-(?:0[1-9]|1[0-2]))?$/, patternMessage: __('YYYY-AA') })
      const taxNoticeDays = r.int('taxNoticeDays', { min: 0, max: 30 })
      const responsibleUserId = r.text('responsibleUserId', { max: 64 })
      return {
        version: r.int('version', { required: true, min: 0 }) ?? 0,
        ...(threshold === undefined
          ? {}
          : { approvalThreshold: threshold ? local(threshold.replace(',', '.')).toDecimalString() : '' }),
        ...(taxRate === undefined ? {} : { taxRate: /[1-9]/.test(taxRate) ? taxRate.replace(',', '.') : '' }),
        ...(payable ? { vatPayableAccountCode: payable } : {}),
        ...(carried ? { vatCarriedAccountCode: carried } : {}),
        ...(taxpayerType ? { taxpayerType } : {}),
        ...(withholdingFrequency ? { withholdingFrequency } : {}),
        ...(eLedger ? { eLedger } : {}),
        ...(taxTrackingStart === undefined ? {} : { taxTrackingStart }),
        ...(taxNoticeDays === undefined ? {} : { taxNoticeDays }),
        ...(responsibleUserId === undefined ? {} : { responsibleUserId }),
      }
    }),
    async handle(input, ctx) {
      const before = await loadSettings(deps)
      if (before.version !== input.version)
        throw new ConflictError(__('Parametreler siz düzenlerken değişti; sayfayı yenileyin.'))
      const issues: InputIssue[] = []
      const ids: Record<string, string | null> = {}
      for (const [key, root] of ACCOUNTS) {
        const code = input[key] ?? before[key]
        const account = await deps.t.accounts.findOne({ code })
        ids[key] = account?.id ?? null
        // Hesap planı yüklenmeden de diğer parametreler kaydedilebilir.
        if (input[key] === undefined || (!account && code === root)) continue
        if (!isUnder(code, root)) issues.push({ path: key, message: __('{root} ya da alt hesabı olmalı', { root }) })
        else if (!account) issues.push({ path: key, message: __('hesap bulunamadı') })
        else if (!account.is_active || !account.is_postable)
          issues.push({ path: key, message: __('hesap kayıt almıyor; etkin bir alt hesap seçin') })
      }
      const { responsibleUserId = before.responsibleUserId } = input
      if (responsibleUserId && responsibleUserId !== before.responsibleUserId && !(await deps.refs.users()).some((u) => u.id === responsibleUserId))
        issues.push({ path: 'responsibleUserId', message: __('kullanıcı bulunamadı') })
      failOn(issues)
      const patch = {
        approval_threshold: input.approvalThreshold ?? before.approvalThreshold,
        vat_payable_account_id: ids.vatPayableAccountCode!,
        vat_carried_account_id: ids.vatCarriedAccountCode!,
        tax_rate: input.taxRate ?? before.taxRate,
        taxpayer_type: input.taxpayerType ?? before.taxpayerType,
        withholding_frequency: input.withholdingFrequency ?? before.withholdingFrequency,
        e_ledger: input.eLedger ?? before.eLedger,
        tax_tracking_start: input.taxTrackingStart ?? before.taxTrackingStart,
        tax_notice_days: input.taxNoticeDays ?? before.taxNoticeDays,
        responsible_user_id: responsibleUserId || null,
        updated_at: ctx.now().toISOString(),
      }
      const row = await deps.t.settings.findOne({})
      if (row) await deps.t.settings.updateVersioned({ id: row.id }, input.version, patch)
      else await deps.t.settings.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...patch, version: 1 })
      const after = await loadSettings(deps)
      ctx.audit.resource(SETTINGS_RESOURCE, ctx.companyId!, {
        approvalThreshold: { before: before.approvalThreshold, after: after.approvalThreshold },
        taxRate: { before: before.taxRate, after: after.taxRate },
        ...Object.fromEntries((['taxpayerType', 'withholdingFrequency', 'eLedger', 'taxTrackingStart', 'taxNoticeDays', 'responsibleUserId'] as const).map((k) => [k, { before: before[k], after: after[k] }])),
        vatPayableAccount: { before: before.vatPayableAccountCode, after: after.vatPayableAccountCode },
        vatCarriedAccount: { before: before.vatCarriedAccountCode, after: after.vatCarriedAccountCode },
      })
      return after
    },
  }
  const lookups: QueryHandlerRegistration<Record<string, never>, { users: ReadonlyArray<{ id: string; name: string }> }> = {
    query: GetSettingsLookups,
    access: SETTINGS,
    handle: async () => ({ users: await deps.refs.users() }),
  }
  return { queries: [get, lookups], commands: [update] }
}
