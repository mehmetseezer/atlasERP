/** İnsan kaynakları ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetHrSettings,
  UpdateHrSettings,
  type HrSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  saturday_workday: number
  sunday_workday: number
  allow_advance: number
  probation_months: number
  accrual_from: string | null
  expense_payment_days: number
  sgk_tracking_from: string | null
  sgk_same_day: number
  responsible_user_id: string | null
  version: number
  updated_at: string
}

const MANAGE = { permission: 'hr.settings.manage' } as const
const RESOURCE = 'hr.settings'
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: HrSettingsDto = {
  saturdayWorkday: false,
  sundayWorkday: false,
  allowAdvance: false,
  probationMonths: 2,
  accrualFrom: null,
  expensePaymentDays: 7,
  sgkTrackingFrom: null,
  sgkSameDay: false,
  responsibleUserId: null,
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<HrSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    saturdayWorkday: row.saturday_workday === 1,
    sundayWorkday: row.sunday_workday === 1,
    allowAdvance: row.allow_advance === 1,
    probationMonths: row.probation_months,
    accrualFrom: row.accrual_from,
    expensePaymentDays: row.expense_payment_days,
    sgkTrackingFrom: row.sgk_tracking_from,
    sgkSameDay: row.sgk_same_day === 1,
    responsibleUserId: row.responsible_user_id,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof HrSettingsDto]: NonNullable<HrSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const saturdayWorkday = r.bool('saturdayWorkday') ?? false
  const sundayWorkday = r.bool('sundayWorkday') ?? false
  const allowAdvance = r.bool('allowAdvance') ?? false
  const probationMonths = r.int('probationMonths', { required: true, min: 0 })
  const accrualFrom = r.text('accrualFrom', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const expensePaymentDays = r.int('expensePaymentDays', { required: true, min: 0, max: 90 })
  const sgkTrackingFrom = r.text('sgkTrackingFrom', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const sgkSameDay = r.bool('sgkSameDay') ?? false
  const responsibleUserId = r.text('responsibleUserId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  return {
    saturdayWorkday,
    sundayWorkday,
    allowAdvance,
    probationMonths: probationMonths as number,
    ...(accrualFrom !== undefined ? { accrualFrom } : {}),
    expensePaymentDays: expensePaymentDays as number,
    ...(sgkTrackingFrom !== undefined ? { sgkTrackingFrom } : {}),
    sgkSameDay,
    ...(responsibleUserId !== undefined ? { responsibleUserId } : {}),
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, HrSettingsDto> => ({
  query: GetHrSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, HrSettingsDto> {
  return {
    command: UpdateHrSettings,
    access: MANAGE,
    validate(raw) {
      const r = new InputReader(raw)
      const version = r.int('version', { required: true, min: 0 }) ?? 0
      const value = readSettingsInput(r)
      r.done()
      return { ...value, version }
    },
    async handle(raw, ctx) {
      const input = raw as ReturnType<typeof readSettingsInput> & { version: number }
      const row = await table.findOne({})
      if ((row?.version ?? 0) !== input.version)
        throw new ConflictError(__('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.'))
      const values = {
        saturday_workday: input.saturdayWorkday ? 1 : 0,
        sunday_workday: input.sundayWorkday ? 1 : 0,
        allow_advance: input.allowAdvance ? 1 : 0,
        probation_months: input.probationMonths,
        accrual_from: input.accrualFrom ?? null,
        expense_payment_days: input.expensePaymentDays,
        sgk_tracking_from: input.sgkTrackingFrom ?? null,
        sgk_same_day: input.sgkSameDay ? 1 : 0,
        responsible_user_id: input.responsibleUserId ?? null,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
