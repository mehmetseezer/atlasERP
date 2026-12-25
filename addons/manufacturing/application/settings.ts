/** Üretim ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError } from '@atlas/kernel'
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
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof ManufacturingSettingsDto]: NonNullable<ManufacturingSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const consumption = r.text('consumption', { required: true, pattern: /^(backflush|manual)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const enforceSequence = r.bool('enforceSequence') ?? true
  const overTolerance = r.text('overTolerance', { required: true, max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  const overheadRate = r.text('overheadRate', { required: true, max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  if (Number(overTolerance) < 0) r.issues.push({ path: 'overTolerance', message: 'eksi olamaz' })
  if (Number(overheadRate) < 0) r.issues.push({ path: 'overheadRate', message: 'eksi olamaz' })
  const makeToOrder = r.text('makeToOrder', { required: true, pattern: /^(off|shortage|always)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  return {
    consumption: consumption as ManufacturingSettingsConsumption,
    enforceSequence,
    overTolerance: overTolerance as string,
    overheadRate: overheadRate as string,
    makeToOrder: makeToOrder as ManufacturingSettingsMakeToOrder,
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
        throw new ConflictError('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.')
      const values = {
        consumption: input.consumption,
        enforce_sequence: input.enforceSequence ? 1 : 0,
        over_tolerance: input.overTolerance,
        overhead_rate: input.overheadRate,
        make_to_order: input.makeToOrder,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
