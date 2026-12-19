/** Stok yönetimi · Kurulum · Stok ayarları (Modül Kitapçığı stock, "Ayarlar"). */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetStockSettings, UpdateStockSettings, type StockSettingsInput } from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

type Values = Record<string, unknown>

async function page(ctx: HttpRequestContext, values?: Values, extra: { failure?: FormFailure; saved?: string } = {}) {
  const [settings, canEdit] = await Promise.all([ctx.queries.ask(GetStockSettings, {}), ctx.can('stock.settings.manage')])
  return respond.view(
    'stock::settings',
    {
      ...extra,
      canEdit,
      values: values ?? { ...settings, deliverySteps: String(settings.deliverySteps), receiptSteps: String(settings.receiptSteps) },
      version: settings.version,
      links: { action: ctx.url('settings.update') },
    },
    extra.failure ? 422 : 200
  )
}

export const show = (ctx: HttpRequestContext): Promise<HttpResponse> =>
  page(ctx, undefined, ctx.query.saved === '1' ? { saved: 'Stok ayarları kaydedildi.' } : {})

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
  }
  try {
    await ctx.commands.dispatch(UpdateStockSettings, {
      ...values,
      deliverySteps: Number(values.deliverySteps),
      receiptSteps: Number(values.receiptSteps),
      version: Number(b.version) || 0,
    } as StockSettingsInput)
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return page(ctx, values, { failure: formFailure(error) })
  }
}
