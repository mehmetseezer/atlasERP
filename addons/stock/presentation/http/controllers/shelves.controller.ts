/** Stok yönetimi · Kurulum · Raf düzeni (koridor, raf ve gözleri tek seferde açar) ve raf etiketleri (ADR-0079). */
import { __, code128 } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CreateShelfGrid, ListLocations, ListWarehouses } from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

/** Bir sayfada yazdırılan en çok etiket */
const MAX = 500

interface Values {
  warehouseId: string
  parentId: string
  aisles: string
  racks: string
  levels: string
  barcodes: boolean
}

async function form(ctx: HttpRequestContext, values: Values, failure?: FormFailure): Promise<HttpResponse> {
  const [warehouses, locations] = await Promise.all([ctx.queries.ask(ListWarehouses, { activeOnly: true }), ctx.queries.ask(ListLocations, {})])
  return respond.view(
    'stock::locations/grid',
    {
      values,
      ...(failure ? { failure } : {}),
      warehouseOptions: warehouses.map((w) => ({ value: w.id, label: w.name, sublabel: w.code })),
      parentOptions: locations.filter((l) => l.warehouseId && l.usage === 'internal').map((l) => ({ value: l.id, label: l.path, sublabel: l.name, parent: l.warehouseId })),
      links: { back: ctx.url('locations.index'), action: ctx.url('locations.grid.store') },
    },
    failure ? 422 : 200
  )
}

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouses = await ctx.queries.ask(ListWarehouses, { activeOnly: true })
  const warehouseId = warehouses.find((w) => w.id === ctx.query.warehouseId)?.id ?? (warehouses.length === 1 ? warehouses[0]!.id : '')
  return form(ctx, { warehouseId, parentId: '', aisles: 'A-C', racks: '10', levels: '4', barcodes: true })
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const v: Values = { warehouseId: str(b.warehouseId), parentId: str(b.parentId), aisles: str(b.aisles).trim(), racks: str(b.racks).trim(), levels: str(b.levels).trim(), barcodes: flag(b.barcodes) }
  try {
    const done = await ctx.commands.dispatch(CreateShelfGrid, { warehouseId: v.warehouseId, ...(v.parentId ? { parentId: v.parentId } : {}), aisles: v.aisles, racks: Number(v.racks), levels: Number(v.levels), barcodes: v.barcodes })
    return respond.redirect(`${ctx.url('locations.index')}?warehouseId=${v.warehouseId}&created=${done.created}&skipped=${done.skipped}`)
  } catch (error) {
    return form(ctx, v, formFailure(error))
  }
}

export async function labels(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [warehouses, all] = await Promise.all([ctx.queries.ask(ListWarehouses, {}), ctx.queries.ask(ListLocations, {})])
  const warehouseId = warehouses.find((w) => w.id === ctx.query.warehouseId)?.id ?? ''
  const under = all.find((l) => l.id === ctx.query.parentId && (!warehouseId || l.warehouseId === warehouseId))
  const found = all.filter((l) => l.barcode && l.isActive && l.usage !== 'transit' && (!warehouseId || l.warehouseId === warehouseId) && (!under || l.id === under.id || l.path.startsWith(`${under.path}/`)))
  return respond.view('stock::locations/labels', {
    filters: { warehouseId, parentId: under?.id ?? '' },
    options: {
      warehouses: [{ value: '', label: __('Tüm depolar') }, ...warehouses.map((w) => ({ value: w.id, label: w.name }))],
      parents: [{ value: '', label: __('Hepsi') }, ...all.filter((l) => l.warehouseId && (!warehouseId || l.warehouseId === warehouseId)).map((l) => ({ value: l.id, label: l.path }))],
    },
    total: found.length,
    more: found.length > MAX ? __('İlk {MAX} etiket gösteriliyor; depo ya da raf seçerek daraltın.', { MAX }) : '',
    labels: found.slice(0, MAX).map((l) => ({ path: l.path, name: l.name, text: l.barcode, bars: code128(l.barcode) ?? null })),
    links: { self: ctx.url('locations.labels'), back: ctx.url('locations.index') },
  })
}
