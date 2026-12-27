/**
 * Fiyatlar · Satış fiyat listeleri (Modül Kitapçığı product, iş kuralları 6–7): liste başlığı ve
 * kademeli, tarihli fiyat satırları.
 */
import { __, translated, decimalText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreatePricelist,
  GetPricelist,
  ListCategories,
  ListPriceCurrencies,
  ListPricelists,
  ListProductUnits,
  ListProducts,
  ListVariants,
  RemovePricelistItem,
  SavePricelistItem,
  UpdatePricelist,
  type AppliesToDto,
  type PriceBasisDto,
  type PricelistDetailDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { dmy, trDecimal, trPrice } from './products.controller.ts'

const MANAGE = 'product.pricelist.manage'
const BASIS_OPTIONS = translated([
  { value: 'fixed', label: 'Sabit fiyat' },
  { value: 'list', label: 'Başka fiyat listesinden' },
  { value: 'cost', label: 'Standart maliyetten' },
])
export const ROUND_OPTIONS = ['0.01', '0.05', '0.1', '0.5', '1', '5', '10'].map((value) => ({ value, label: decimalText(value) }))
export const APPLIES_LABELS: Record<AppliesToDto, string> = translated({
  all: 'Tüm ürünler',
  category: 'Kategori',
  template: 'Ürün',
  variant: 'Varyant',
})

const period = (from: string, to: string) => (from || to ? `${dmy(from) || '…'} – ${dmy(to) || '…'}` : __('Süresiz'))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [lists, canManage] = await Promise.all([
    ctx.queries.ask(ListPricelists, { includeInactive: true }),
    ctx.can(MANAGE),
  ])
  return respond.view('product::pricelists/index', {
    lists: lists.map((l) => ({ ...l, period: period(l.validFrom, l.validTo) })),
    canManage,
    links: { create: ctx.url('pricelists.new'), show: (id: string) => ctx.url('pricelists.show', { id }) },
  })
}

type Values = Record<string, unknown>
interface ItemFailure {
  readonly failure: FormFailure
  readonly values: Values
}

const SAVED: Record<string, string> = translated({
  '1': 'Fiyat listesi kaydedildi.',
  'items': 'Fiyat satırları güncellendi.',
})

async function form(
  ctx: HttpRequestContext,
  data: { list?: PricelistDetailDto; values: Values },
  extra: { failure?: FormFailure; saved?: string; item?: ItemFailure },
  status?: number
): Promise<HttpResponse> {
  const list = data.list
  const [currencies, canManage, categories, products, variants, units, lists, canCost] = await Promise.all([
    ctx.queries.ask(ListPriceCurrencies, {}),
    ctx.can(MANAGE),
    list ? ctx.queries.ask(ListCategories, {}) : Promise.resolve([]),
    list ? ctx.queries.ask(ListProducts, {}) : Promise.resolve([]),
    list ? ctx.queries.ask(ListVariants, {}) : Promise.resolve([]),
    list ? ctx.queries.ask(ListProductUnits, {}) : Promise.resolve([]),
    list ? ctx.queries.ask(ListPricelists, {}) : Promise.resolve([]),
    ctx.can('product.cost.read'),
  ])
  const id = list?.id ?? ''
  return respond.view(
    'product::pricelists/form',
    {
      ...data,
      ...extra,
      canManage,
      currencyOptions: currencies.map((c) => ({ value: c, label: c })),
      appliesOptions: Object.entries(APPLIES_LABELS).map(([value, label]) => ({ value, label })),
      targetOptions: {
        category: categories.map((c) => ({ value: c.id, label: c.path, sublabel: c.code })),
        template: products.map((p) => ({ value: p.id, label: p.name, sublabel: p.code })),
        variant: variants.map((v) => ({ value: v.id, label: v.code, sublabel: v.name })),
      },
      // Maliyet formülü maliyeti görebilene ve maliyetin para birimindeki listede açıktır.
      basisOptions: BASIS_OPTIONS.filter((b) => b.value !== 'cost' || (canCost && list?.currencyCode === 'TRY')),
      baseListOptions: lists
        .filter((l) => l.id !== id && l.currencyCode === list?.currencyCode)
        .map((l) => ({ value: l.id, label: l.name, sublabel: l.code })),
      roundOptions: ROUND_OPTIONS,
      unitOptions: units.map((u) => ({ value: u.code, label: u.name, sublabel: u.code })),
      appliesLabels: APPLIES_LABELS,
      items: (list?.items ?? []).map((i) => ({
        ...i,
        priceText: i.formula || trPrice(i.price),
        qtyText: Number(i.minQty) > 0 ? __('{minQty} ve üstü', { minQty: trDecimal(i.minQty) }) : __('Her miktar'),
        period: period(i.validFrom, i.validTo),
      })),
      links: {
        index: ctx.url('pricelists.index'),
        action: list ? ctx.url('pricelists.update', { id }) : ctx.url('pricelists.store'),
        priceUpdate: list ? `${ctx.url('price-update.show')}?pricelistId=${id}` : '',
        items: list ? ctx.url('pricelists.items.store', { id }) : '',
        removeItem: (childId: string) => ctx.url('pricelists.items.remove', { id, childId }),
      },
    },
    status
  )
}

const values = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  currencyCode: str(ctx.body.currencyCode),
  validFrom: str(ctx.body.validFrom),
  validTo: str(ctx.body.validTo),
  includesTax: flag(ctx.body.includesTax),
  priority: str(ctx.body.priority),
  isDefault: flag(ctx.body.isDefault),
  isActive: flag(ctx.body.isActive),
})

const input = (v: Values) => ({
  code: v.code as string,
  name: v.name as string,
  currencyCode: v.currencyCode as string,
  ...(v.validFrom ? { validFrom: v.validFrom as string } : {}),
  ...(v.validTo ? { validTo: v.validTo as string } : {}),
  includesTax: v.includesTax === true,
  ...(v.priority ? { priority: Number(v.priority) } : {}),
  isDefault: v.isDefault === true,
  isActive: v.isActive === true,
})

export const create = (ctx: HttpRequestContext) =>
  form(ctx, { values: { currencyCode: 'TRY', priority: '10', isActive: true } }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx)
  try {
    const list = await ctx.commands.dispatch(CreatePricelist, input(v))
    return respond.redirect(`${ctx.url('pricelists.show', { id: list.id })}?saved=1`)
  } catch (error) {
    return form(ctx, { values: v }, { failure: formFailure(error) }, 422)
  }
}

const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetPricelist, { id: ctx.params.id! }).catch(() => undefined)

const listValues = (l: PricelistDetailDto): Values => ({ ...l, priority: String(l.priority) })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const list = await load(ctx)
  if (!list) return respond.redirect(ctx.url('pricelists.index'))
  const key = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
  return form(ctx, { list, values: listValues(list) }, SAVED[key] ? { saved: SAVED[key] } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx)
  try {
    await ctx.commands.dispatch(UpdatePricelist, { ...input(v), id: ctx.params.id!, version: Number(ctx.body.version) })
    return respond.redirect(`${ctx.url('pricelists.show', { id: ctx.params.id! })}?saved=1`)
  } catch (error) {
    const list = await load(ctx)
    if (!list) return respond.redirect(ctx.url('pricelists.index'))
    return form(ctx, { list, values: v }, { failure: formFailure(error) }, 422)
  }
}

async function itemAction(ctx: HttpRequestContext, action: () => Promise<void>, v: Values = {}) {
  const id = ctx.params.id!
  try {
    await action()
    return respond.redirect(`${ctx.url('pricelists.show', { id })}?saved=items#items`)
  } catch (error) {
    const failure = formFailure(error)
    const list = await load(ctx)
    if (!list) return respond.redirect(ctx.url('pricelists.index'))
    return form(ctx, { list, values: listValues(list) }, { item: { failure, values: v } }, 422)
  }
}

export function saveItem(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const appliesTo = (str(b.appliesTo) || 'template') as AppliesToDto
  const v: Values = {
    appliesTo,
    targetId: appliesTo === 'all' ? '' : str(b[`target_${appliesTo}`]),
    minQty: str(b.minQty),
    uomCode: str(b.uomCode),
    price: str(b.price),
    basis: str(b.basis) || 'fixed',
    basePricelistId: str(b.basePricelistId),
    percent: str(b.percent),
    roundTo: str(b.roundTo),
    validFrom: str(b.validFrom),
    validTo: str(b.validTo),
  }
  const s = (k: string) => v[k] as string
  return itemAction(
    ctx,
    async () => {
      await ctx.commands.dispatch(SavePricelistItem, {
        pricelistId: ctx.params.id!,
        appliesTo,
        ...(s('targetId') ? { targetId: s('targetId') } : {}),
        basis: s('basis') as PriceBasisDto,
        ...(s('basis') === 'fixed'
          ? { price: s('price').replace(',', '.') }
          : { percent: s('percent'), roundTo: s('roundTo'), ...(s('basePricelistId') ? { basePricelistId: s('basePricelistId') } : {}) }),
        ...(s('minQty') ? { minQty: s('minQty').replace(',', '.') } : {}),
        ...(s('uomCode') ? { uomCode: s('uomCode') } : {}),
        ...(s('validFrom') ? { validFrom: s('validFrom') } : {}),
        ...(s('validTo') ? { validTo: s('validTo') } : {}),
      })
    },
    v
  )
}

export function removeItem(ctx: HttpRequestContext): Promise<HttpResponse> {
  return itemAction(ctx, async () => {
    await ctx.commands.dispatch(RemovePricelistItem, { id: ctx.params.childId! })
  })
}
