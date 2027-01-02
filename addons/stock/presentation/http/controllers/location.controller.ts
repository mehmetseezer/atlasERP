/** Stok yönetimi · Kurulum · Lokasyonlar: ağaç listesi, kayıt ve silme (iskelet: atlas make:entity). */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateLocation,
  DeleteLocation,
  GetLocation,
  ListLocations,
  ListWarehouses,
  UpdateLocation,
  type LocationDto,
  type LocationInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'locations'
const MANAGE = 'stock.warehouse.manage'
const ID = /^[0-9A-Za-z_-]{10,40}$/

export const USAGE_LABEL: Record<string, string> = translated({
  internal: 'İç lokasyon',
  quarantine: 'Karantina',
  transit: 'Transit',
  supplier: 'Tedarikçi (sanal)',
  customer: 'Müşteri (sanal)',
  production: 'Üretim (sanal)',
  scrap: 'Fire (sanal)',
  inventory_loss: 'Sayım farkı (sanal)',
})
const usageOptions = () => ['internal', 'quarantine', 'transit'].map((value) => ({ value, label: USAGE_LABEL[value]! }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = typeof ctx.query.warehouseId === 'string' && ID.test(ctx.query.warehouseId) ? ctx.query.warehouseId : ''
  const [rows, warehouses, canCreate] = await Promise.all([
    ctx.queries.ask(ListLocations, warehouseId ? { warehouseId } : {}),
    ctx.queries.ask(ListWarehouses, {}),
    ctx.can(MANAGE),
  ])
  const current = warehouses.find((w) => w.id === warehouseId)
  return respond.view('stock::locations/index', {
    canCreate,
    ...(ctx.query.created !== undefined ? { saved: __('{created} raf açıldı, zaten var olan {skipped} kod atlandı.', { created: Number(ctx.query.created) || 0, skipped: Number(ctx.query.skipped) || 0 }) } : {}),
    filter: current ? `${current.code} · ${current.name}` : '',
    rows: rows.map((d) => ({
      id: d.id,
      depth: d.path.split('/').length - 1,
      cells: [d.path, d.name, USAGE_LABEL[d.usage] ?? d.usage, d.barcode, d.isBlocked ? __('Bloke') : d.isActive ? '' : __('Pasif')],
    })),
    links: {
      create: `${ctx.url(`${PREFIX}.new`)}${warehouseId ? `?warehouseId=${warehouseId}` : ''}`,
      grid: `${ctx.url('locations.grid')}${warehouseId ? `?warehouseId=${warehouseId}` : ''}`,
      labels: `${ctx.url('locations.labels')}${warehouseId ? `?warehouseId=${warehouseId}` : ''}`,
      all: ctx.url(`${PREFIX}.index`),
      show: (id: string) => ctx.url(`${PREFIX}.show`, { id }),
    },
  })
}

interface Values {
  warehouseId: string
  parentId: string
  code: string
  name: string
  usage: string
  barcode: string
  isBlocked: string
  isActive: string
}

async function form(
  ctx: HttpRequestContext,
  record: LocationDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canManage, all] = await Promise.all([ctx.can(MANAGE), ctx.queries.ask(ListLocations, {})])
  // Üst lokasyon her deponun iç lokasyonlarından seçilir; depo üst lokasyondan gelir.
  const parents = all.filter(
    (l) => l.warehouseId && (!record || (l.id !== record.id && !l.path.startsWith(`${record.path}/`)))
  )
  const system = !!record?.isSystem
  return respond.view(
    'stock::locations/form',
    {
      record: record ?? null,
      title: record ? record.path : __('Yeni lokasyon'),
      number: record ? record.path : '',
      values,
      system,
      parentOptions: parents.map((l) => ({ value: l.id, label: l.path, sublabel: l.name })),
      usageOptions: system && record ? [{ value: record.usage, label: USAGE_LABEL[record.usage] ?? record.usage }] : usageOptions(),
      editable: canManage,
      deletable: !!record && canManage && !system,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: LocationDto): Values => ({
  warehouseId: d.warehouseId ?? '',
  parentId: d.parentId ?? '',
  code: d.code,
  name: d.name,
  usage: d.usage,
  barcode: d.barcode,
  isBlocked: d.isBlocked ? 'true' : '',
  isActive: d.isActive ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  warehouseId: str(ctx.body.warehouseId),
  parentId: str(ctx.body.parentId),
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  usage: str(ctx.body.usage),
  barcode: str(ctx.body.barcode),
  isBlocked: flag(ctx.body.isBlocked) ? 'true' : '',
  isActive: flag(ctx.body.isActive) ? 'true' : '',
})

/** Form değerlerini komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
const inputOf = (v: Values) =>
  ({
    warehouseId: v.warehouseId,
    ...(v.parentId ? { parentId: v.parentId } : {}),
    code: v.code,
    name: v.name,
    usage: v.usage,
    barcode: v.barcode,
    isBlocked: v.isBlocked === 'true',
    isActive: v.isActive === 'true',
  }) as LocationInput

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = typeof ctx.query.warehouseId === 'string' && ID.test(ctx.query.warehouseId) ? ctx.query.warehouseId : ''
  const warehouses = await ctx.queries.ask(ListWarehouses, { activeOnly: true })
  const w = warehouses.find((x) => x.id === warehouseId) ?? (warehouses.length === 1 ? warehouses[0] : undefined)
  return form(ctx, undefined, { warehouseId: w?.id ?? '', parentId: w?.stockLocationId ?? '', usage: 'internal', isActive: 'true' }, {})
}

/** Depo, seçilen üst lokasyondan gelir. */
async function withWarehouse(ctx: HttpRequestContext, v: Values): Promise<Values> {
  if (!v.parentId) return v
  const parent = (await ctx.queries.ask(ListLocations, {})).find((l) => l.id === v.parentId)
  return { ...v, warehouseId: parent?.warehouseId ?? '' }
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = await withWarehouse(ctx, read(ctx))
  try {
    const record = await ctx.commands.dispatch(CreateLocation, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLocation, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLocation, { id: ctx.params.id! })
  const posted = read(ctx)
  // Sistem lokasyonunda yer, kod ve tür değişmez; formda kilitli alanlar gönderilmez.
  const v: Values = record.isSystem
    ? { ...valuesOf(record), name: posted.name, barcode: posted.barcode, isBlocked: posted.isBlocked }
    : { ...posted, warehouseId: record.warehouseId ?? '', parentId: posted.parentId || (record.parentId ?? '') }
  try {
    await ctx.commands.dispatch(UpdateLocation, {
      ...inputOf(v),
      ...(record.isSystem ? { usage: 'internal' as const } : {}),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLocation, { id: ctx.params.id! })
  return respond.view('stock::locations/delete', {
    record,
    title: record.path,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteLocation, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetLocation, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
