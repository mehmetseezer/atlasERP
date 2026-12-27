/** Fiyatlar · Toplu fiyat güncelleme: seçim, önizleme ve uygulama (Modül Kitapçığı product, v1.1). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ApplyPriceUpdate,
  ListBrands,
  ListCategories,
  ListPricelists,
  PreviewPriceUpdate,
  type PriceUpdateInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { ROUND_OPTIONS } from './pricelists.controller.ts'
import { dmy, trDecimal, trPrice } from './products.controller.ts'

const FIELDS = ['pricelistId', 'categoryId', 'brandId', 'mode', 'value', 'roundTo', 'validFrom'] as const
type Values = Record<(typeof FIELDS)[number], string>

const valuesOf = (source: Readonly<Record<string, unknown>>): Values =>
  Object.fromEntries(FIELDS.map((k) => [k, str(source[k])])) as Values

const toInput = (v: Values): PriceUpdateInput => ({
  pricelistId: v.pricelistId,
  mode: v.mode as PriceUpdateInput['mode'],
  value: v.value,
  roundTo: v.roundTo,
  ...(v.categoryId ? { categoryId: v.categoryId } : {}),
  ...(v.brandId ? { brandId: v.brandId } : {}),
  ...(v.validFrom ? { validFrom: v.validFrom } : {}),
})

async function page(ctx: HttpRequestContext, given: Values, failed?: FormFailure, status?: number): Promise<HttpResponse> {
  const [lists, categories, brands] = await Promise.all([
    ctx.queries.ask(ListPricelists, {}),
    ctx.queries.ask(ListCategories, {}),
    ctx.queries.ask(ListBrands, {}),
  ])
  const values = { ...given, mode: given.mode || 'percent' }
  let failure = failed
  // Değer girilmeden önizleme istenmez: sayfa menüden boş açılır.
  const preview =
    values.pricelistId && values.value
      ? await ctx.queries.ask(PreviewPriceUpdate, toInput(values)).catch((error: unknown) => {
          failure ??= formFailure(error)
          return undefined
        })
      : undefined
  return respond.view(
    'product::pricelists/price-update',
    {
      values,
      failure,
      saved: ctx.query.updated ? __('{updated} fiyat güncellendi.', { updated: str(ctx.query.updated) }) : '',
      listOptions: lists.map((l) => ({ value: l.id, label: l.name, sublabel: `${l.code} · ${l.currencyCode}` })),
      categoryOptions: categories.map((c) => ({ value: c.id, label: c.path, sublabel: c.code })),
      brandOptions: brands.map((b) => ({ value: b.id, label: b.name })),
      modeOptions: [
        { value: 'percent', label: __('Yüzde') },
        { value: 'amount', label: __('Tutar') },
      ],
      roundOptions: ROUND_OPTIONS,
      preview: preview && {
        ...preview,
        rows: preview.rows.map((r) => ({
          ...r,
          qtyText: Number(r.minQty) > 0 ? __('{minQty} ve üstü', { minQty: trDecimal(r.minQty) }) : __('Her miktar'),
          oldText: trPrice(r.oldPrice),
          newText: trPrice(r.newPrice),
          period: r.validFrom || r.validTo ? `${dmy(r.validFrom) || '…'} – ${dmy(r.validTo) || '…'}` : __('Süresiz'),
        })),
      },
      startText: dmy(values.validFrom),
      links: {
        index: ctx.url('pricelists.index'),
        self: ctx.url('price-update.show'),
        apply: ctx.url('price-update.apply'),
        list: values.pricelistId ? ctx.url('pricelists.show', { id: values.pricelistId }) : '',
      },
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, valuesOf(ctx.query))

export async function apply(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = valuesOf(ctx.body)
  try {
    const { updated } = await ctx.commands.dispatch(ApplyPriceUpdate, { ...toInput(values), stamp: str(ctx.body.stamp) })
    return respond.redirect(`${ctx.url('price-update.show')}?pricelistId=${encodeURIComponent(values.pricelistId)}&updated=${updated}`)
  } catch (error) {
    return page(ctx, values, formFailure(error), 422)
  }
}
