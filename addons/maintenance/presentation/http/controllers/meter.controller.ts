/** Bakım · Sayaçlar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateMeter,
  DeleteMeter,
  GetMeter,
  PageMeters,
  UpdateMeter,
  MeterUnitOptions,
  ListEquipmentList,
  MeterPanel,
  type MeterDto,
  type MeterInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'meters'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('maintenance.meter.create'), ctx.can('maintenance.meter.update'), ctx.can('maintenance.meter.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], value: string | undefined): Option[] =>
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

const equipmentOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEquipmentList, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('maintenance.meter.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, equipmentChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    equipmentOptions(ctx),
  ])
  const fields = [
    { value: 'equipmentId', label: __('Ekipman'), options: equipmentChoices },
    { value: 'name', label: __('Ad') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageMeters, { grid })
  return respond.view('maintenance::meters/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(equipmentChoices, d.equipmentId), d.name, optionLabel(MeterUnitOptions, d.unit), num(d.currentValue), num(d.totalValue), dmy(d.lastReadOn)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  equipmentId: string
  name: string
  unit: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: MeterDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [equipmentChoices] = await Promise.all([equipmentOptions(ctx)])
  const panels = record ? await ctx.panels(MeterPanel, { meterId: record.id }) : []
  return respond.view(
    'maintenance::meters/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni sayaç'),
      number: record ? record.name : '',
      values,
      options: {
        equipmentId: withCurrent(equipmentChoices, values.equipmentId),
        unit: MeterUnitOptions,
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { currentValue: num(record.currentValue), totalValue: num(record.totalValue), lastReadOn: dmy(record.lastReadOn) } : {},
      deletable: !!record && canDelete,
      panels,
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

const valuesOf = (d: MeterDto): Values => ({
  equipmentId: d.equipmentId ?? '',
  name: d.name,
  unit: d.unit ?? '',
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  equipmentId: str(ctx.body.equipmentId),
  name: str(ctx.body.name),
  unit: str(ctx.body.unit),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.equipmentId ? { equipmentId: v.equipmentId } : {}),
    name: v.name,
    ...(v.unit ? { unit: v.unit } : {}),
    active: v.active === 'true',
  }) as MeterInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  name: __('Çalışma saati'),
  unit: 'hour',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateMeter, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMeter, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMeter, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateMeter, {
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
  const record = await ctx.queries.ask(GetMeter, { id: ctx.params.id! })
  return respond.view('maintenance::meters/delete', {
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
    await ctx.commands.dispatch(DeleteMeter, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetMeter, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
