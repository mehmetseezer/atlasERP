/** Perakende ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetPosSettings,
  UpdatePosSettings,
  type PosSettingsStockTiming,
  type PosSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  stock_timing: string
  allow_negative_stock: number
  discount_limit: string
  difference_limit: string
  return_without_receipt: number
  offline_hours: number
  post_invoice: number
  version: number
  updated_at: string
}

const MANAGE = { permission: 'pos.settings.manage' } as const
const RESOURCE = 'pos.settings'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: PosSettingsDto = {
  stockTiming: 'immediate',
  allowNegativeStock: false,
  discountLimit: '10',
  differenceLimit: '50',
  returnWithoutReceipt: false,
  offlineHours: 24,
  postInvoice: false,
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<PosSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    stockTiming: row.stock_timing as PosSettingsStockTiming,
    allowNegativeStock: row.allow_negative_stock === 1,
    discountLimit: row.discount_limit,
    differenceLimit: row.difference_limit,
    returnWithoutReceipt: row.return_without_receipt === 1,
    offlineHours: row.offline_hours,
    postInvoice: row.post_invoice === 1,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof PosSettingsDto]: NonNullable<PosSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const stockTiming = r.text('stockTiming', { required: true, pattern: /^(immediate|shift_close)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const allowNegativeStock = r.bool('allowNegativeStock') ?? false
  const discountLimit = r.text('discountLimit', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('discountLimit', discountLimit, { min: '0', max: '100' })
  const differenceLimit = r.text('differenceLimit', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('differenceLimit', differenceLimit, { min: '0' })
  const returnWithoutReceipt = r.bool('returnWithoutReceipt') ?? false
  const offlineHours = r.int('offlineHours', { required: true, min: 0, max: 168 })
  const postInvoice = r.bool('postInvoice') ?? false
  return {
    stockTiming: stockTiming as PosSettingsStockTiming,
    allowNegativeStock,
    discountLimit: discountLimit as string,
    differenceLimit: differenceLimit as string,
    returnWithoutReceipt,
    offlineHours: offlineHours as number,
    postInvoice,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, PosSettingsDto> => ({
  query: GetPosSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, PosSettingsDto> {
  return {
    command: UpdatePosSettings,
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
        stock_timing: input.stockTiming,
        allow_negative_stock: input.allowNegativeStock ? 1 : 0,
        discount_limit: input.discountLimit,
        difference_limit: input.differenceLimit,
        return_without_receipt: input.returnWithoutReceipt ? 1 : 0,
        offline_hours: input.offlineHours,
        post_invoice: input.postInvoice ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
