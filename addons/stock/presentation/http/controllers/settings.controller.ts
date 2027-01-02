/** Stok yönetimi · Kurulum · Stok ayarları (Modül Kitapçığı stock, "Ayarlar"). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CheckStockConsistency,
  GetStockSettings,
  ListStockAlertUsers,
  UpdateStockSettings,
  type QuantCheckResult,
  type StockSettingsInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, list, str, type FormFailure } from '../form-errors.ts'

type Values = Record<string, unknown>

async function page(ctx: HttpRequestContext, values?: Values, extra: { failure?: FormFailure; saved?: string; consistency?: QuantCheckResult } = {}) {
  const [settings, users, canEdit] = await Promise.all([
    ctx.queries.ask(GetStockSettings, {}),
    ctx.queries.ask(ListStockAlertUsers, {}),
    ctx.can('stock.settings.manage'),
  ])
  return respond.view(
    'stock::settings',
    {
      consistency: null,
      ...extra,
      canEdit,
      values: values ?? {
        ...settings,
        deliverySteps: String(settings.deliverySteps),
        receiptSteps: String(settings.receiptSteps),
        expiryAlertDays: String(settings.expiryAlertDays),
      },
      userOptions: users.map((u) => ({ value: u.id, label: u.name })),
      version: settings.version,
      links: { action: ctx.url('settings.update'), consistency: ctx.url('settings.consistency') },
    },
    extra.failure ? 422 : 200
  )
}

export const show = (ctx: HttpRequestContext): Promise<HttpResponse> =>
  page(ctx, undefined, ctx.query.saved === '1' ? { saved: __('Stok ayarları kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const values = {
    negativeStock: flag(b.negativeStock),
    costBasis: str(b.costBasis),
    defaultCostMethod: str(b.defaultCostMethod),
    deliverySteps: str(b.deliverySteps) || '1',
    receiptSteps: str(b.receiptSteps) || '1',
    autoReserve: str(b.autoReserve),
    fefo: flag(b.fefo),
    countFreeze: flag(b.countFreeze),
    barcodeRequired: flag(b.barcodeRequired),
    alertUserIds: list(b.alertUserIds),
    expiryAlertDays: str(b.expiryAlertDays) || '30',
    countAlertValue: str(b.countAlertValue),
    transitReceipt: flag(b.transitReceipt),
    adjustmentLimit: str(b.adjustmentLimit).trim().replace(',', '.'),
  }
  try {
    await ctx.commands.dispatch(UpdateStockSettings, {
      ...values,
      deliverySteps: Number(values.deliverySteps),
      receiptSteps: Number(values.receiptSteps),
      expiryAlertDays: Number(values.expiryAlertDays) || values.expiryAlertDays,
      version: Number(b.version) || 0,
    } as StockSettingsInput)
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return page(ctx, values, { failure: formFailure(error) })
  }
}

/** Tutarlılık denetimi (iş kuralı 1): quants ile hareketleri karşılaştırır, istenirse düzeltir. */
export async function consistency(ctx: HttpRequestContext): Promise<HttpResponse> {
  const repair = ctx.body.repair === '1'
  try {
    const result = await ctx.commands.dispatch(CheckStockConsistency, repair ? { repair: true } : {})
    const saved = result.differences.length === 0
      ? __('{checked} stok satırı denetlendi; quants hareketlerle tutarlı.', { checked: result.checked })
      : repair
        ? __('{repaired} stok satırı hareketlere göre düzeltildi.', { repaired: result.repaired })
        : __('{count} stok satırı hareketlerle tutmuyor.', { count: result.differences.length })
    return page(ctx, undefined, { saved, consistency: result })
  } catch (error) {
    return page(ctx, undefined, { failure: formFailure(error) })
  }
}
