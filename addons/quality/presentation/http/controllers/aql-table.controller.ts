/** Kalite · AQL tabloları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateAqlTable,
  DeleteAqlTable,
  GetAqlTable,
  PageAqlTables,
  LoadStandardAqlTables,
  UpdateAqlTable,
  type AqlTableDetailDto,
  type AqlTableDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './aql-table-line.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'aql-tables'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('quality.aql-table.create'), ctx.can('quality.aql-table.update'), ctx.can('quality.aql-table.delete')])


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'code', label: 'Kod' },
  { value: 'name', label: 'Ad' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate]] = await Promise.all([
    can(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageAqlTables, { grid })
  return respond.view('quality::aql-tables/index', {
    canCreate,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.code, d.name, d.active ? __('Evet') : __('Hayır')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), defaults: ctx.url(`${PREFIX}.defaults`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  notes: string
  active: string
  lines: LineValues[]
}

async function form(
  ctx: HttpRequestContext,
  record: AqlTableDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const editable = record ? canUpdate : canCreate
  return respond.view(
    'quality::aql-tables/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni AQL tablosu'),
      number: record ? record.code : '',
      values,
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
      deletable: !!record && canDelete,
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

const valuesOf = (d: AqlTableDetailDto): Values => ({
  code: d.code,
  name: d.name,
  notes: d.notes,
  active: d.active ? 'true' : '',
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  notes: str(ctx.body.notes),
  active: flag(ctx.body.active) ? 'true' : '',
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    notes: v.notes,
    active: v.active === 'true',
    lines: lineInputs(v.lines),
  }) as AqlTableDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function loadDefaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(LoadStandardAqlTables, {})
  return respond.redirect(ctx.url(`${PREFIX}.index`))
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateAqlTable, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAqlTable, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAqlTable, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateAqlTable, {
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
  const record = await ctx.queries.ask(GetAqlTable, { id: ctx.params.id! })
  return respond.view('quality::aql-tables/delete', {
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
    await ctx.commands.dispatch(DeleteAqlTable, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetAqlTable, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
