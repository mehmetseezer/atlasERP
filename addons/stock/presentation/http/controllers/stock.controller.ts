/** Stok yönetimi · Stok: stok durumu (ürün × lokasyon) ve stok hareketleri (salt okuma). */
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListMoves, ListQuants, ListWarehouses } from '../../../contracts/index.ts'

const ID = /^[0-9A-Za-z_-]{10,40}$/
const param = (ctx: HttpRequestContext, key: string) => {
  const v = ctx.query[key]
  return typeof v === 'string' && ID.test(v) ? v : ''
}
const trDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

/** Ekranda gösterilen en çok hareket; daha eskisi ürün ya da belge süzgeciyle açılır */
const MOVE_LIMIT = 1000

export async function quants(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = param(ctx, 'warehouseId')
  const [rows, warehouses] = await Promise.all([
    ctx.queries.ask(ListQuants, warehouseId ? { warehouseId } : {}),
    ctx.queries.ask(ListWarehouses, {}),
  ])
  const code = new Map(warehouses.map((w) => [w.id, w.code]))
  return respond.view('stock::stock/quants', {
    ...gridPage(
      ctx.query,
      rows.map((r) => ({ ...r, warehouse: code.get(r.warehouseId) ?? '', expiry: r.expiryDate ? trDate(r.expiryDate) : '' })),
      [
        { value: 'variantCode', label: 'Ürün kodu' },
        { value: 'variantName', label: 'Ürün' },
        { value: 'locationPath', label: 'Lokasyon' },
        { value: 'lotCode', label: 'Lot / seri' },
      ]
    ),
    filters: [{ id: '', label: 'Tüm depolar' }, ...warehouses.map((w) => ({ id: w.id, label: w.code }))].map((f) => ({
      ...f,
      href: `${ctx.url('quants.index')}${f.id ? `?warehouseId=${f.id}` : ''}`,
      active: f.id === warehouseId,
    })),
    links: { moves: (variantId: string) => `${ctx.url('moves.index')}?variantId=${variantId}` },
  })
}

export async function moves(ctx: HttpRequestContext): Promise<HttpResponse> {
  const variantId = param(ctx, 'variantId')
  const transferId = param(ctx, 'transferId')
  const [rows, canValue] = await Promise.all([
    ctx.queries.ask(ListMoves, { ...(variantId ? { variantId } : {}), ...(transferId ? { transferId } : {}), limit: MOVE_LIMIT }),
    ctx.can('stock.valuation.read'),
  ])
  return respond.view('stock::stock/moves', {
    filtered: !!(variantId || transferId),
    canValue,
    capped: rows.length === MOVE_LIMIT,
    ...gridPage(
      ctx.query,
      rows.map((m) => ({ ...m, day: trDate(m.date) })),
      [
        { value: 'variantCode', label: 'Ürün kodu' },
        { value: 'variantName', label: 'Ürün' },
        { value: 'transferNumber', label: 'Belge' },
        { value: 'lotCode', label: 'Lot / seri' },
      ]
    ),
    links: { all: ctx.url('moves.index'), transfer: (id: string) => ctx.url('transfers.show', { id }) },
  })
}
