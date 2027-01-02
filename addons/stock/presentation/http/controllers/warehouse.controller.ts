/** Stok yönetimi · Kurulum · Depolar: liste, kayıt ve silme (iskelet: atlas make:entity). */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateWarehouse,
  DeleteWarehouse,
  GetStockSettings,
  GetWarehouse,
  ListStockAlertUsers,
  ListWarehouses,
  UpdateWarehouse,
  type WarehouseDto,
  type WarehouseInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'warehouses'
const MANAGE = 'stock.warehouse.manage'

export const TYPE_LABEL: Record<string, string> = translated({
  main: 'Ana depo',
  store: 'Mağaza',
  transit: 'Transit',
  consignment: 'Konsinye',
})
const typeOptions = () => Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))
const STEP_OPTIONS = translated({
  receipt: [
    { value: '1', label: 'Tek adım: doğrudan rafa' },
    { value: '2', label: 'İki adım: kabul, yerleştirme' },
    { value: '3', label: 'Üç adım: kabul, kontrol, yerleştirme' },
  ],
  delivery: [
    { value: '1', label: 'Tek adım: doğrudan sevk' },
    { value: '2', label: 'İki adım: topla, sevk et' },
    { value: '3', label: 'Üç adım: topla, paketle, sevk et' },
  ],
})

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, canCreate] = await Promise.all([ctx.queries.ask(ListWarehouses, {}), ctx.can(MANAGE)])
  return respond.view('stock::warehouses/index', {
    canCreate,
    rows: rows.map((d) => ({
      id: d.id,
      cells: [d.code, d.name, TYPE_LABEL[d.type] ?? d.type, String(d.locationCount), d.isActive ? __('Etkin') : __('Pasif')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  type: string
  address: string
  managerUserId: string
  deliverySteps: string
  receiptSteps: string
  isActive: string
}

async function form(
  ctx: HttpRequestContext,
  record: WarehouseDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canManage, users] = await Promise.all([ctx.can(MANAGE), ctx.can('stock.move.read').then((ok) => (ok ? ctx.queries.ask(ListStockAlertUsers, {}) : []))])
  return respond.view(
    'stock::warehouses/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni depo'),
      number: record ? record.code : '',
      values,
      typeOptions: typeOptions(),
      userOptions: [{ value: '', label: __('Atanmadı') }, ...users.map((u) => ({ value: u.id, label: u.name }))],
      stepOptions: STEP_OPTIONS,
      editable: canManage,
      deletable: !!record && canManage,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        locations: record ? `${ctx.url('locations.index')}?warehouseId=${record.id}` : '',
        grid: record && canManage ? `${ctx.url('locations.grid')}?warehouseId=${record.id}` : '',
        newLocation: record && canManage ? `${ctx.url('locations.new')}?warehouseId=${record.id}` : '',
      },
    },
    status
  )
}

const valuesOf = (d: WarehouseDto): Values => ({
  code: d.code,
  name: d.name,
  type: d.type,
  address: d.address,
  managerUserId: d.managerUserId ?? '',
  deliverySteps: String(d.deliverySteps),
  receiptSteps: String(d.receiptSteps),
  isActive: d.isActive ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  type: str(ctx.body.type),
  address: str(ctx.body.address),
  managerUserId: str(ctx.body.managerUserId),
  deliverySteps: str(ctx.body.deliverySteps) || '1',
  receiptSteps: str(ctx.body.receiptSteps) || '1',
  isActive: flag(ctx.body.isActive) ? 'true' : '',
})

/** Form değerlerini komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    type: v.type,
    address: v.address,
    managerUserId: v.managerUserId,
    deliverySteps: Number(v.deliverySteps),
    receiptSteps: Number(v.receiptSteps),
    isActive: v.isActive === 'true',
  }) as WarehouseInput

/** Adım sayıları stok ayarlarındaki yeni depo varsayılanından gelir */
export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const s = await ctx.queries.ask(GetStockSettings, {})
  return form(ctx, undefined, { type: 'main', deliverySteps: String(s.deliverySteps), receiptSteps: String(s.receiptSteps), isActive: 'true' }, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateWarehouse, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWarehouse, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWarehouse, { id: ctx.params.id! })
  const v = { ...read(ctx), code: record.code }
  try {
    await ctx.commands.dispatch(UpdateWarehouse, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWarehouse, { id: ctx.params.id! })
  return respond.view('stock::warehouses/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteWarehouse, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetWarehouse, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
