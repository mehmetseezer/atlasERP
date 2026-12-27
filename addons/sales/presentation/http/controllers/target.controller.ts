/** Satış ve pazarlama · Satış hedefleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTarget,
  DeleteTarget,
  GetTarget,
  PageTargets,
  UpdateTarget,
  TargetScopeOptions,
  ListTeams,
  ListTargetLinkChoices,
  type TargetDetailDto,
  type TargetDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './target-line.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'targets'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('sales.target.create'), ctx.can('sales.target.update'), ctx.can('sales.target.delete')])
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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

const teamOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTargetLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('sales.target.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, teamChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    teamOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'teamId', label: __('Ekip'), options: teamChoices },
    { value: 'userId', label: __('Kişi'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageTargets, { grid })
  return respond.view('sales::targets/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(TargetScopeOptions, d.scope), optionLabel(teamChoices, d.teamId), optionLabel(baseUserChoices, d.userId), d.year === null ? '' : String(d.year), money(d.annualRevenue)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  scope: string
  teamId: string
  userId: string
  year: string
  annualRevenue: string
  notes: string
  lines: LineValues[]
}

async function form(
  ctx: HttpRequestContext,
  record: TargetDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [teamChoices, baseUserChoices] = await Promise.all([teamOptions(ctx), baseUserOptions(ctx)])
  const editable = record ? canUpdate : canCreate
  return respond.view(
    'sales::targets/form',
    {
      record: record ?? null,
      title: record ? __('Satış hedefi') : __('Yeni satış hedefi'),
      number: record ? '' : '',
      values,
      options: {
        scope: TargetScopeOptions,
        teamId: withCurrent(teamChoices, values.teamId),
        userId: withCurrent(baseUserChoices, values.userId),
      },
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

const valuesOf = (d: TargetDetailDto): Values => ({
  scope: d.scope ?? '',
  teamId: d.teamId ?? '',
  userId: d.userId ?? '',
  year: d.year === null ? '' : String(d.year),
  annualRevenue: d.annualRevenue ?? '',
  notes: d.notes,
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  scope: str(ctx.body.scope),
  teamId: str(ctx.body.teamId),
  userId: str(ctx.body.userId),
  year: str(ctx.body.year),
  annualRevenue: str(ctx.body.annualRevenue),
  notes: str(ctx.body.notes),
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.scope ? { scope: v.scope } : {}),
    ...(v.teamId ? { teamId: v.teamId } : {}),
    ...(v.userId ? { userId: v.userId } : {}),
    ...(v.year ? { year: Number(v.year) } : {}),
    ...(v.annualRevenue ? { annualRevenue: v.annualRevenue } : {}),
    notes: v.notes,
    lines: lineInputs(v.lines),
  }) as TargetDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  scope: 'team',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateTarget, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTarget, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTarget, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateTarget, {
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
  const record = await ctx.queries.ask(GetTarget, { id: ctx.params.id! })
  return respond.view('sales::targets/delete', {
    record,
    title: __('Satış hedefi'),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteTarget, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetTarget, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
