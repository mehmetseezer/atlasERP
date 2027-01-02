/** Stok yönetimi · Stok: stok durumu (ürün × lokasyon) ve stok hareketleri (salt okuma). */
import { __, translated } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListMoves, ListQuants, ListWarehouses, type QuantDto } from '../../../contracts/index.ts'
import { ownerNames } from '../owners.ts'

const ID = /^[0-9A-Za-z_-]{10,40}$/
const param = (ctx: HttpRequestContext, key: string) => {
  const v = ctx.query[key]
  return typeof v === 'string' && ID.test(v) ? v : ''
}
/** Stok durumunda sahip süzgeci */
const OWNERS = translated({ own: 'Bizim malımız', partners: 'Müşteri malı' } as const)
const trDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

/** Ekranda gösterilen en çok hareket; daha eskisi ürün ya da belge süzgeciyle açılır */
const MOVE_LIMIT = 1000

export async function quants(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = param(ctx, 'warehouseId')
  const owner = (Object.keys(OWNERS) as Array<keyof typeof OWNERS>).find((k) => k === ctx.query.owner)
  const [rows, warehouses] = await Promise.all([
    ctx.queries.ask(ListQuants, { ...(warehouseId ? { warehouseId } : {}), ...(owner ? { owner } : {}) }),
    ctx.queries.ask(ListWarehouses, {}),
  ])
  const nameOf = await ownerNames(ctx, rows)
  const link = (params: Record<string, string>) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString()
    return `${ctx.url('quants.index')}${query ? `?${query}` : ''}`
  }
  const code = new Map(warehouses.map((w) => [w.id, w.code]))
  return respond.view('stock::stock/quants', {
    ...gridPage(
      ctx.query,
      rows.map((r) => ({ ...r, ownerName: nameOf(r.ownerId), warehouse: code.get(r.warehouseId) ?? '', expiry: r.expiryDate ? trDate(r.expiryDate) : '' })),
      [
        { value: 'variantCode', label: __('Ürün kodu') },
        { value: 'variantName', label: __('Ürün') },
        { value: 'locationPath', label: __('Lokasyon') },
        { value: 'lotCode', label: __('Lot / seri') },
        { value: 'ownerName', label: __('Mal sahibi') },
      ]
    ),
    owners: [{ id: '', label: __('Tümü') }, ...Object.entries(OWNERS).map(([id, label]) => ({ id, label }))].map((f) => ({ ...f, href: link({ warehouseId, owner: f.id }), active: f.id === (owner ?? '') })),
    filters: [{ id: '', label: __('Tüm depolar') }, ...warehouses.map((w) => ({ id: w.id, label: w.code }))].map((f) => ({
      ...f,
      href: link({ warehouseId: f.id, owner: owner ?? '' }),
      active: f.id === warehouseId,
    })),
    canAdjust: await ctx.can('stock.adjustment.create'),
    links: {
      card: (variantId: string) => ctx.url('products.show', { id: variantId }),
      adjust: (q: QuantDto) => `${ctx.url('adjustments.new')}?${new URLSearchParams({ warehouseId: q.warehouseId, quant: [q.variantId, q.locationId, q.ownerId ?? '', q.lotCode ?? ''].join('|') })}`,
    },
  })
}

export async function moves(ctx: HttpRequestContext): Promise<HttpResponse> {
  const variantId = param(ctx, 'variantId')
  const transferId = param(ctx, 'transferId')
  const [rows, canValue] = await Promise.all([
    ctx.queries.ask(ListMoves, { ...(variantId ? { variantId } : {}), ...(transferId ? { transferId } : {}), limit: MOVE_LIMIT }),
    ctx.can('stock.valuation.read'),
  ])
  const nameOf = await ownerNames(ctx, rows)
  return respond.view('stock::stock/moves', {
    filtered: !!(variantId || transferId),
    canValue,
    capped: rows.length === MOVE_LIMIT,
    ...gridPage(
      ctx.query,
      rows.map((m) => ({ ...m, ownerName: nameOf(m.ownerId), day: trDate(m.date) })),
      [
        { value: 'variantCode', label: __('Ürün kodu') },
        { value: 'variantName', label: __('Ürün') },
        { value: 'transferNumber', label: __('Belge') },
        { value: 'lotCode', label: __('Lot / seri') },
        { value: 'ownerName', label: __('Mal sahibi') },
      ]
    ),
    links: { all: ctx.url('moves.index'), transfer: (id: string) => ctx.url('transfers.show', { id }) },
  })
}
