/** Nakliye ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetLogisticsSettings,
  UpdateLogisticsSettings,
  type LogisticsSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  block_expired: number
  vat_rate: number
  withholding_code: string
  withhold_sale: number
  withhold_purchase: number
  map_key: string
  storage_price: string
  storage_free_days: number
  require_pod: number
  instruction_terms: string
  version: number
  updated_at: string
}

const MANAGE = { permission: 'logistics.settings.manage' } as const
const RESOURCE = 'logistics.settings'

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: LogisticsSettingsDto = {
  blockExpired: true,
  vatRate: 20,
  withholdingCode: '624',
  withholdSale: false,
  withholdPurchase: true,
  mapKey: '',
  storagePrice: '0',
  storageFreeDays: 0,
  requirePod: false,
  instructionTerms: '',
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<LogisticsSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    blockExpired: row.block_expired === 1,
    vatRate: row.vat_rate,
    withholdingCode: row.withholding_code,
    withholdSale: row.withhold_sale === 1,
    withholdPurchase: row.withhold_purchase === 1,
    mapKey: row.map_key,
    storagePrice: row.storage_price,
    storageFreeDays: row.storage_free_days,
    requirePod: row.require_pod === 1,
    instructionTerms: row.instruction_terms,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof LogisticsSettingsDto]: NonNullable<LogisticsSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const blockExpired = r.bool('blockExpired') ?? true
  const vatRate = r.int('vatRate', { required: true, min: 0, max: 100 })
  const withholdingCode = r.text('withholdingCode', { max: 200 }) ?? ''
  const withholdSale = r.bool('withholdSale') ?? false
  const withholdPurchase = r.bool('withholdPurchase') ?? true
  const mapKey = r.text('mapKey', { pattern: /^[\w-]{20,100}$/, patternMessage: __('Google\'ın verdiği anahtarı olduğu gibi yapıştırın') }) ?? ''
  const storagePrice = (r.text('storagePrice', { max: 20, pattern: /^\d{1,13}([.,]\d{1,2})?$/, patternMessage: __('en çok 2 ondalıklı sayı') }) || '0').replace(',', '.')
  const storageFreeDays = r.int('storageFreeDays', { min: 0, max: 365 }) ?? 0
  return {
    storagePrice,
    storageFreeDays,
    requirePod: r.bool('requirePod') ?? false,
    instructionTerms: r.text('instructionTerms', { max: 2000 }) ?? '',
    blockExpired,
    vatRate: vatRate as number,
    withholdingCode,
    withholdSale,
    withholdPurchase,
    mapKey,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, LogisticsSettingsDto> => ({
  query: GetLogisticsSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, LogisticsSettingsDto> {
  return {
    command: UpdateLogisticsSettings,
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
        block_expired: input.blockExpired ? 1 : 0,
        vat_rate: input.vatRate,
        withholding_code: input.withholdingCode,
        withhold_sale: input.withholdSale ? 1 : 0,
        withhold_purchase: input.withholdPurchase ? 1 : 0,
        map_key: input.mapKey,
        storage_price: input.storagePrice,
        storage_free_days: input.storageFreeDays,
        require_pod: input.requirePod ? 1 : 0,
        instruction_terms: input.instructionTerms,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
