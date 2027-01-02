/** Bordro ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetPayrollSettings,
  ListPayrollUsers,
  UpdatePayrollSettings,
  type PayrollSettingsDayBasis,
  type PayrollSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  day_basis: string
  pay_sick_days: number
  monthly_hours: number
  payment_day: number
  responsible_user_id: string | null
  pension_provider: string
  version: number
  updated_at: string
}

const MANAGE = { permission: 'payroll.settings.manage' } as const
const RESOURCE = 'payroll.settings'

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: PayrollSettingsDto = {
  dayBasis: 'fixed',
  paySickDays: false,
  monthlyHours: 225,
  paymentDay: 0,
  responsibleUserId: null,
  pensionProvider: '',
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<PayrollSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    dayBasis: row.day_basis as PayrollSettingsDayBasis,
    paySickDays: row.pay_sick_days === 1,
    monthlyHours: row.monthly_hours,
    paymentDay: row.payment_day,
    responsibleUserId: row.responsible_user_id,
    pensionProvider: row.pension_provider,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof PayrollSettingsDto]: NonNullable<PayrollSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const dayBasis = r.text('dayBasis', { required: true, pattern: /^(fixed|calendar)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const paySickDays = r.bool('paySickDays') ?? false
  const monthlyHours = r.int('monthlyHours', { required: true, min: 1, max: 300 })
  const paymentDay = r.int('paymentDay', { required: true, min: 0, max: 28 })
  const responsibleUserId = r.text('responsibleUserId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const pensionProvider = r.text('pensionProvider', { max: 200 }) ?? ''
  return {
    dayBasis: dayBasis as PayrollSettingsDayBasis,
    paySickDays,
    monthlyHours: monthlyHours as number,
    paymentDay: paymentDay as number,
    ...(responsibleUserId !== undefined ? { responsibleUserId } : {}),
    pensionProvider,
  }
}

export const listUsers = (users: () => Promise<Array<{ value: string; label: string }>>): QueryHandlerRegistration<Record<string, never>, ReadonlyArray<{ value: string; label: string }>> => ({ query: ListPayrollUsers, access: MANAGE, handle: users })

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, PayrollSettingsDto> => ({
  query: GetPayrollSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, PayrollSettingsDto> {
  return {
    command: UpdatePayrollSettings,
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
        day_basis: input.dayBasis,
        pay_sick_days: input.paySickDays ? 1 : 0,
        monthly_hours: input.monthlyHours,
        payment_day: input.paymentDay,
        responsible_user_id: input.responsibleUserId ?? null,
        pension_provider: input.pensionProvider,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
