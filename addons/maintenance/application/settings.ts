/** Bakım ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetMaintenanceSettings,
  HasVerifyStep,
  UpdateMaintenanceSettings,
  type MaintenanceSettingsDueBasis,
  type MaintenanceSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  lead_days: number
  due_basis: string
  verify_step: number
  hourly_cost: string
  version: number
  updated_at: string
}

const MANAGE = { permission: 'maintenance.settings.manage' } as const
const RESOURCE = 'maintenance.settings'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: MaintenanceSettingsDto = {
  leadDays: 7,
  dueBasis: 'completion',
  verifyStep: false,
  hourlyCost: '0',
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<MaintenanceSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    leadDays: row.lead_days,
    dueBasis: row.due_basis as MaintenanceSettingsDueBasis,
    verifyStep: row.verify_step === 1,
    hourlyCost: row.hourly_cost,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof MaintenanceSettingsDto]: NonNullable<MaintenanceSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const leadDays = r.int('leadDays', { required: true, min: 0, max: 365 })
  const dueBasis = r.text('dueBasis', { required: true, pattern: /^(completion|plan)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const verifyStep = r.bool('verifyStep') ?? false
  const hourlyCost = r.text('hourlyCost', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('hourlyCost', hourlyCost, { min: '0' })
  return {
    leadDays: leadDays as number,
    dueBasis: dueBasis as MaintenanceSettingsDueBasis,
    verifyStep,
    hourlyCost: hourlyCost as string,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, MaintenanceSettingsDto> => ({
  query: GetMaintenanceSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export const hasVerifyStep = (table: ScopedTable<SettingsRow>): QueryHandlerRegistration<Record<string, never>, boolean> => ({
  query: HasVerifyStep,
  access: { permission: 'maintenance.work-order.read' },
  handle: async () => (await loadSettings(table)).verifyStep,
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, MaintenanceSettingsDto> {
  return {
    command: UpdateMaintenanceSettings,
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
        lead_days: input.leadDays,
        due_basis: input.dueBasis,
        verify_step: input.verifyStep ? 1 : 0,
        hourly_cost: input.hourlyCost,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
