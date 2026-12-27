/** Filo ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetFleetSettings,
  UpdateFleetSettings,
  type FleetSettingsCardColumns,
  type FleetSettingsCostCenter,
  type FleetSettingsDto,
} from '../contracts/index.ts'
import { parseReminderDays } from '../domain/compliance.ts'

export type SettingsRow = {
  id: string
  company_id: string
  reminder_days: string
  require_full_tank: number
  consumption_tolerance: number
  service_lead_km: number
  service_lead_days: number
  open_mtv: number
  card_columns: string
  cost_center: string
  vat_rate: number
  version: number
  updated_at: string
}

const MANAGE = { permission: 'fleet.settings.manage' } as const
const RESOURCE = 'fleet.settings'

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: FleetSettingsDto = {
  reminderDays: '30,15,1',
  requireFullTank: false,
  consumptionTolerance: 20,
  serviceLeadKm: 1000,
  serviceLeadDays: 15,
  openMtv: true,
  cardColumns: 'auto',
  costCenter: 'department',
  vatRate: 20,
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<FleetSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    reminderDays: row.reminder_days,
    requireFullTank: row.require_full_tank === 1,
    consumptionTolerance: row.consumption_tolerance,
    serviceLeadKm: row.service_lead_km,
    serviceLeadDays: row.service_lead_days,
    openMtv: row.open_mtv === 1,
    cardColumns: row.card_columns as FleetSettingsCardColumns,
    costCenter: row.cost_center as FleetSettingsCostCenter,
    vatRate: row.vat_rate,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof FleetSettingsDto]: NonNullable<FleetSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const reminderDays = r.text('reminderDays', { required: true, max: 200 }) ?? ''
  if (reminderDays && !parseReminderDays(reminderDays)) r.issues.push({ path: 'reminderDays', message: __('virgülle ayrılmış en çok 10 gün sayısı (örnek: 30,15,1)') })
  const requireFullTank = r.bool('requireFullTank') ?? false
  const consumptionTolerance = r.int('consumptionTolerance', { required: true, min: 1, max: 500 })
  const serviceLeadKm = r.int('serviceLeadKm', { required: true, min: 0, max: 100000 })
  const serviceLeadDays = r.int('serviceLeadDays', { required: true, min: 0, max: 365 })
  const openMtv = r.bool('openMtv') ?? true
  const cardColumns = r.text('cardColumns', { required: true, pattern: /^(auto|order)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const costCenter = r.text('costCenter', { required: true, pattern: /^(department|none)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const vatRate = r.int('vatRate', { required: true, min: 0, max: 100 })
  return {
    reminderDays,
    requireFullTank,
    consumptionTolerance: consumptionTolerance as number,
    serviceLeadKm: serviceLeadKm as number,
    serviceLeadDays: serviceLeadDays as number,
    openMtv,
    cardColumns: cardColumns as FleetSettingsCardColumns,
    costCenter: costCenter as FleetSettingsCostCenter,
    vatRate: vatRate as number,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, FleetSettingsDto> => ({
  query: GetFleetSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, FleetSettingsDto> {
  return {
    command: UpdateFleetSettings,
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
        reminder_days: input.reminderDays,
        require_full_tank: input.requireFullTank ? 1 : 0,
        consumption_tolerance: input.consumptionTolerance,
        service_lead_km: input.serviceLeadKm,
        service_lead_days: input.serviceLeadDays,
        open_mtv: input.openMtv ? 1 : 0,
        card_columns: input.cardColumns,
        cost_center: input.costCenter,
        vat_rate: input.vatRate,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
