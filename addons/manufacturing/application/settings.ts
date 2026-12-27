/** Üretim ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetManufacturingSettings,
  UpdateManufacturingSettings,
  type ManufacturingSettingsConsumption,
  type ManufacturingSettingsMakeToOrder,
  type ManufacturingSettingsShopfloorSignIn,
  type ManufacturingSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  consumption: string
  enforce_sequence: number
  over_tolerance: string
  overhead_rate: string
  make_to_order: string
  mrp_horizon_days: number
  mrp_freeze_days: number
  mrp_late_supply_days: number
  mrp_buy_lead_days: number
  mrp_produce_lead_days: number
  mrp_safety_stock: number
  mrp_actions: number
  mrp_advance_margin: number
  mrp_postpone_margin: number
  mrp_nightly: number
  shopfloor_sign_in: string
  version: number
  updated_at: string
}

const MANAGE = { permission: 'manufacturing.settings.manage' } as const
const RESOURCE = 'manufacturing.settings'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: ManufacturingSettingsDto = {
  consumption: 'backflush',
  enforceSequence: true,
  overTolerance: '0',
  overheadRate: '0',
  makeToOrder: 'shortage',
  mrpHorizonDays: 90,
  mrpFreezeDays: 0,
  mrpLateSupplyDays: 7,
  mrpBuyLeadDays: 7,
  mrpProduceLeadDays: 1,
  mrpSafetyStock: true,
  mrpActions: true,
  mrpAdvanceMargin: 0,
  mrpPostponeMargin: 3,
  mrpNightly: false,
  shopfloorSignIn: 'user',
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<ManufacturingSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    consumption: row.consumption as ManufacturingSettingsConsumption,
    enforceSequence: row.enforce_sequence === 1,
    overTolerance: row.over_tolerance,
    overheadRate: row.overhead_rate,
    makeToOrder: row.make_to_order as ManufacturingSettingsMakeToOrder,
    mrpHorizonDays: row.mrp_horizon_days,
    mrpFreezeDays: row.mrp_freeze_days,
    mrpLateSupplyDays: row.mrp_late_supply_days,
    mrpBuyLeadDays: row.mrp_buy_lead_days,
    mrpProduceLeadDays: row.mrp_produce_lead_days,
    mrpSafetyStock: row.mrp_safety_stock === 1,
    mrpActions: row.mrp_actions === 1,
    mrpAdvanceMargin: row.mrp_advance_margin,
    mrpPostponeMargin: row.mrp_postpone_margin,
    mrpNightly: row.mrp_nightly === 1,
    shopfloorSignIn: row.shopfloor_sign_in as ManufacturingSettingsShopfloorSignIn,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof ManufacturingSettingsDto]: NonNullable<ManufacturingSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const consumption = r.text('consumption', { required: true, pattern: /^(backflush|manual)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const enforceSequence = r.bool('enforceSequence') ?? true
  const overTolerance = r.text('overTolerance', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const overheadRate = r.text('overheadRate', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  if (Number(overTolerance) < 0) r.issues.push({ path: 'overTolerance', message: __('eksi olamaz') })
  if (Number(overheadRate) < 0) r.issues.push({ path: 'overheadRate', message: __('eksi olamaz') })
  const makeToOrder = r.text('makeToOrder', { required: true, pattern: /^(off|shortage|always)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const mrpHorizonDays = r.int('mrpHorizonDays', { required: true, min: 1, max: 730 })
  const mrpFreezeDays = r.int('mrpFreezeDays', { required: true, min: 0, max: 365 })
  const mrpLateSupplyDays = r.int('mrpLateSupplyDays', { required: true, min: 0, max: 365 })
  const mrpBuyLeadDays = r.int('mrpBuyLeadDays', { required: true, min: 0, max: 365 })
  const mrpProduceLeadDays = r.int('mrpProduceLeadDays', { required: true, min: 0, max: 365 })
  const mrpSafetyStock = r.bool('mrpSafetyStock') ?? true
  const mrpActions = r.bool('mrpActions') ?? true
  const mrpAdvanceMargin = r.int('mrpAdvanceMargin', { required: true, min: 0, max: 365 })
  const mrpPostponeMargin = r.int('mrpPostponeMargin', { required: true, min: 0, max: 365 })
  const mrpNightly = r.bool('mrpNightly') ?? false
  const shopfloorSignIn = r.text('shopfloorSignIn', { required: true, pattern: /^(user|badge)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  return {
    consumption: consumption as ManufacturingSettingsConsumption,
    enforceSequence,
    overTolerance: overTolerance as string,
    overheadRate: overheadRate as string,
    makeToOrder: makeToOrder as ManufacturingSettingsMakeToOrder,
    mrpHorizonDays: mrpHorizonDays as number,
    mrpFreezeDays: mrpFreezeDays as number,
    mrpLateSupplyDays: mrpLateSupplyDays as number,
    mrpBuyLeadDays: mrpBuyLeadDays as number,
    mrpProduceLeadDays: mrpProduceLeadDays as number,
    mrpSafetyStock,
    mrpActions,
    mrpAdvanceMargin: mrpAdvanceMargin as number,
    mrpPostponeMargin: mrpPostponeMargin as number,
    mrpNightly,
    shopfloorSignIn: shopfloorSignIn as ManufacturingSettingsShopfloorSignIn,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, ManufacturingSettingsDto> => ({
  query: GetManufacturingSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, ManufacturingSettingsDto> {
  return {
    command: UpdateManufacturingSettings,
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
        consumption: input.consumption,
        enforce_sequence: input.enforceSequence ? 1 : 0,
        over_tolerance: input.overTolerance,
        overhead_rate: input.overheadRate,
        make_to_order: input.makeToOrder,
        mrp_horizon_days: input.mrpHorizonDays,
        mrp_freeze_days: input.mrpFreezeDays,
        mrp_late_supply_days: input.mrpLateSupplyDays,
        mrp_buy_lead_days: input.mrpBuyLeadDays,
        mrp_produce_lead_days: input.mrpProduceLeadDays,
        mrp_safety_stock: input.mrpSafetyStock ? 1 : 0,
        mrp_actions: input.mrpActions ? 1 : 0,
        mrp_advance_margin: input.mrpAdvanceMargin,
        mrp_postpone_margin: input.mrpPostponeMargin,
        mrp_nightly: input.mrpNightly ? 1 : 0,
        shopfloor_sign_in: input.shopfloorSignIn,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
