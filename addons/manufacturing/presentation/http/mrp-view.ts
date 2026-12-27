/** İhtiyaç planlaması ekranlarının ortak metinleri: ürün ve depo adları, belge bağlantıları, sayı ve tarih. */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { ListMrpLinkChoices, type DemandKind, type MrpSuggestionKind, type SupplyKind } from '../../contracts/index.ts'

export interface Option {
  readonly value: string
  readonly label: string
}

export const dmy = (date: string) => date.slice(0, 10).split('-').reverse().join('.')
export const num = (v: string | number) => Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 3 })

/** Ürünü ya da depoyu görme izni olmayan kullanıcıda ad boş kalır; ekran yine açılır. */
async function choices(ctx: HttpRequestContext, source: 'productVariant' | 'stockWarehouse'): Promise<Option[]> {
  try {
    return await ctx.queries.ask(ListMrpLinkChoices, { source })
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}
export async function mrpNames(ctx: HttpRequestContext) {
  const [products, warehouses] = await Promise.all([choices(ctx, 'productVariant'), choices(ctx, 'stockWarehouse')])
  const reader = (options: Option[], missing: string) => {
    const labels = new Map(options.map((o) => [o.value, o.label]))
    return (id: string) => labels.get(id) ?? missing
  }
  return { products, warehouses, product: reader(products, __('Listede olmayan ürün')), warehouse: reader(warehouses, __('Listede olmayan depo')) }
}

export const KIND_TONES: Readonly<Record<MrpSuggestionKind, string>> = { produce: 'info', buy: 'info', advance: 'warning', postpone: 'warning', decrease: 'warning', cancel: 'danger' }

const DEMANDS: Readonly<Record<DemandKind, string>> = translated({
  sales: 'Satış siparişi',
  forecast: 'Satış tahmini',
  work_order: 'İş emri malzemesi',
  planned: 'Üretim önerisi malzemesi',
  reservation: 'Rezervasyon',
  transfer: 'Depo çıkışı',
  shortfall: 'Eksi stok',
  safety: 'Emniyet stoğu',
})
const SUPPLIES: Readonly<Record<SupplyKind, string>> = translated({ on_hand: 'Eldeki stok', work_order: 'İş emri', purchase: 'Satın alma', transfer: 'Depo girişi', planned: 'Planlama önerisi' })

const PATHS: Readonly<Record<string, string>> = {
  'sales.order': '/sales/orders/',
  'purchase.order': '/purchase/orders/',
  'purchase.requisition': '/purchase/requisitions/',
  'stock.transfer': '/stock/transfers/',
  'manufacturing.work-order': '/manufacturing/work-orders/',
  'manufacturing.forecast': '/manufacturing/forecasts/',
}
export const docHref = (type: string, id: string) => (id && PATHS[type] ? `${PATHS[type]}${id}` : '')

interface Ref {
  readonly type: string
  readonly id: string
  readonly no: string
  readonly date: string
}
const refView = (ctx: HttpRequestContext, label: string, ref: Ref & { readonly kind: string }) => ({
  label,
  no: ref.no,
  href: ref.kind === 'planned' && ref.id ? ctx.url('mrp-suggestions.show', { id: ref.id }) : docHref(ref.type, ref.id),
  date: ref.kind === 'on_hand' || ref.kind === 'shortfall' || ref.kind === 'safety' ? '' : dmy(ref.date),
})
export const demandView = (ctx: HttpRequestContext, d: Ref & { readonly kind: DemandKind }) => refView(ctx, DEMANDS[d.kind], d)
export const supplyView = (ctx: HttpRequestContext, s: Ref & { readonly kind: SupplyKind }) => refView(ctx, SUPPLIES[s.kind], s)
export const profileHref = (ctx: HttpRequestContext, at: { readonly variantId: string; readonly warehouseId: string }) =>
  `${ctx.url('mrp-profile.show')}?${new URLSearchParams({ variantId: at.variantId, warehouseId: at.warehouseId }).toString()}`
