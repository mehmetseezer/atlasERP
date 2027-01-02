/**
 * Stok ayarları (Modül Kitapçığı stock, "Ayarlar"). Şirket başına tek satır; satır yoksa
 * varsayılanlar geçerlidir (negatif stok kapalı, ortalama maliyet, tek adım).
 */
import { ConcurrencyError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetStockSettings,
  ListStockAlertUsers,
  UpdateStockSettings,
  type StockSettingsDto,
  type StockSettingsInput,
} from '../contracts/index.ts'
import { VALUE, format, isDecimal, parse } from '../domain/decimal.ts'
import { READ, SETTINGS, type StockDeps } from './deps.ts'
import type { SettingsRow } from './rows.ts'

export type StockSettings = Omit<SettingsRow, 'id' | 'company_id' | 'updated_at'>

export const DEFAULTS: StockSettings = {
  negative_stock: 0,
  cost_basis: 'company',
  default_cost_method: 'average',
  delivery_steps: 1,
  receipt_steps: 1,
  auto_reserve: 'on_delivery',
  fefo: 0,
  count_freeze: 1,
  barcode_required: 0,
  alert_user_ids: '',
  expiry_alert_days: 30,
  count_alert_value: '',
  transit_receipt: 1,
  adjustment_limit: '',
  version: 0,
}

/** Bu sürümde seçilebilen maliyet yöntemleri; standart maliyet manufacturing ile gelir. */
export const SUPPORTED_COST_METHODS = ['average', 'fifo'] as const

export async function loadSettings(deps: StockDeps): Promise<StockSettings> {
  return (await deps.t.settings.findOne({})) ?? DEFAULTS
}

export const toSettings = (s: StockSettings): StockSettingsDto => ({
  negativeStock: s.negative_stock === 1,
  costBasis: s.cost_basis,
  defaultCostMethod: s.default_cost_method,
  deliverySteps: s.delivery_steps,
  receiptSteps: s.receipt_steps,
  autoReserve: s.auto_reserve,
  fefo: s.fefo === 1,
  countFreeze: s.count_freeze === 1,
  barcodeRequired: s.barcode_required === 1,
  alertUserIds: alertUsers(s),
  expiryAlertDays: s.expiry_alert_days,
  countAlertValue: s.count_alert_value,
  transitReceipt: s.transit_receipt === 1,
  adjustmentLimit: s.adjustment_limit,
  version: s.version,
})

export const alertUsers = (s: Pick<StockSettings, 'alert_user_ids'>): string[] => s.alert_user_ids.split(',').filter(Boolean)

function oneOf<T extends string>(r: InputReader, path: string, allowed: readonly T[], fallback: T, message: string): T {
  const v = (r.text(path) ?? fallback) as T
  if (!allowed.includes(v)) r.issues.push({ path, message })
  return v
}

export function readSettingsInput(r: InputReader, raw: unknown = {}): StockSettingsInput {
  const version = r.int('version', { required: true, min: 0 }) ?? 0
  const steps = (path: 'deliverySteps' | 'receiptSteps') => r.int(path, { min: 1, max: 3 }) ?? 1
  return {
    version,
    negativeStock: r.bool('negativeStock') ?? false,
    costBasis: oneOf(r, 'costBasis', ['company', 'warehouse'], 'company', __('şirket ya da depo olmalı')),
    defaultCostMethod: oneOf(
      r,
      'defaultCostMethod',
      SUPPORTED_COST_METHODS,
      'average',
      __('hareketli ağırlıklı ortalama ya da FIFO (LIFO Türkiye’de kullanılmaz; standart maliyet üretimle gelir)')
    ),
    deliverySteps: steps('deliverySteps'),
    receiptSteps: steps('receiptSteps'),
    autoReserve: oneOf(r, 'autoReserve', ['on_confirm', 'on_delivery', 'manual'], 'on_delivery', __('geçersiz seçim')),
    fefo: r.bool('fefo') ?? false,
    countFreeze: r.bool('countFreeze') ?? true,
    barcodeRequired: r.bool('barcodeRequired') ?? false,
    ...alertInput(r, (raw ?? {}) as Record<string, unknown>),
  }
}

function alertInput(r: InputReader, raw: Record<string, unknown>): Partial<Pick<StockSettingsInput, 'alertUserIds' | 'expiryAlertDays' | 'countAlertValue' | 'transitReceipt' | 'adjustmentLimit'>> {
  const alertUserIds = 'alertUserIds' in raw ? r.list('alertUserIds', { pattern: ID, max: 20 }) : undefined
  const expiryAlertDays = r.int('expiryAlertDays', { min: 1, max: 365 })
  const amount = (path: 'countAlertValue' | 'adjustmentLimit') => {
    const t = r.text(path, { max: 20 })?.trim().replace(',', '.')
    if (!t) return t
    if (isDecimal(t, 2) && !t.startsWith('-')) return format(parse(t, VALUE), VALUE)
    r.issues.push({ path, message: __('pozitif tutar olmalı (en çok 2 ondalık)') })
    return undefined
  }
  const countAlertValue = amount('countAlertValue')
  const adjustmentLimit = amount('adjustmentLimit')
  const transitReceipt = r.bool('transitReceipt')
  return {
    ...(adjustmentLimit !== undefined ? { adjustmentLimit } : {}),
    ...(transitReceipt !== undefined ? { transitReceipt } : {}),
    ...(alertUserIds !== undefined ? { alertUserIds } : {}),
    ...(expiryAlertDays !== undefined ? { expiryAlertDays } : {}),
    ...(countAlertValue !== undefined ? { countAlertValue } : {}),
  }
}

export function settingsQueryHandlers(deps: StockDeps) {
  const get: QueryHandlerRegistration<Record<string, never>, StockSettingsDto> = {
    query: GetStockSettings,
    access: READ,
    handle: async () => toSettings(await loadSettings(deps)),
  }
  const users: QueryHandlerRegistration<Record<string, never>, Array<{ id: string; name: string }>> = {
    query: ListStockAlertUsers,
    access: READ,
    handle: () => deps.catalog.users(),
  }
  return [get, users]
}

export function settingsCommandHandlers(deps: StockDeps) {
  const update: CommandHandlerRegistration<StockSettingsInput, StockSettingsDto> = {
    command: UpdateStockSettings,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const value = readSettingsInput(r, input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const columns = {
        negative_stock: input.negativeStock ? 1 : 0,
        cost_basis: input.costBasis,
        default_cost_method: input.defaultCostMethod,
        delivery_steps: input.deliverySteps,
        receipt_steps: input.receiptSteps,
        auto_reserve: input.autoReserve,
        fefo: input.fefo ? 1 : 0,
        count_freeze: input.countFreeze ? 1 : 0,
        barcode_required: input.barcodeRequired ? 1 : 0,
        updated_at: now,
      }
      const row = await deps.t.settings.findOne({})
      const current = row ?? DEFAULTS
      if (input.alertUserIds) {
        const known = new Set((await deps.catalog.users()).map((u) => u.id))
        if (input.alertUserIds.some((id) => !known.has(id))) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'alertUserIds', message: __('kullanıcı bulunamadı') }])
      }
      const alerts = {
        alert_user_ids: input.alertUserIds ? [...new Set(input.alertUserIds)].join(',') : current.alert_user_ids,
        expiry_alert_days: input.expiryAlertDays ?? current.expiry_alert_days,
        count_alert_value: input.countAlertValue ?? current.count_alert_value,
        adjustment_limit: input.adjustmentLimit ?? current.adjustment_limit,
        transit_receipt: input.transitReceipt === undefined ? current.transit_receipt : input.transitReceipt ? 1 : 0,
      }
      // İş kuralı 7: maliyet yöntemi ve bazı stok hareketi gördükten sonra değiştirilemez.
      if ((current.default_cost_method !== input.defaultCostMethod || current.cost_basis !== input.costBasis) && (await deps.t.moves.count()) > 0)
        throw new ValidationError(__('Geçersiz girdi'), [
          {
            path: current.default_cost_method !== input.defaultCostMethod ? 'defaultCostMethod' : 'costBasis',
            message: __('stok hareketi olduktan sonra değiştirilemez; değişiklik dönem başında değerleme farkı fişiyle yapılır'),
          },
        ])
      let version = 1
      if (row) version = await deps.t.settings.updateVersioned({ id: row.id }, input.version, { ...columns, ...alerts })
      else {
        if (input.version !== 0) throw new ConcurrencyError(__('Stok ayarları siz düzenlerken değişti; sayfayı yenileyin.'))
        await deps.t.settings.insert({ id: ctx.newId(), company_id: ctx.companyId!, version, ...columns, ...alerts })
      }
      ctx.audit.resource('stock.settings', ctx.companyId!)
      return toSettings({ ...columns, ...alerts, version })
    },
  }
  return [update]
}
