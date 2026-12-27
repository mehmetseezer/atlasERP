/** Müşteri ilişkileri · Puanlama kuralları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateScoringRule,
  DeleteScoringRule,
  GetScoringRule,
  PageScoringRules,
  UpdateScoringRule,
  ScoringRuleCriterionOptions,
  ScoringRuleIndustryOptions,
  ScoringRuleCompanySizeOptions,
  ListSources,
  type ScoringRuleDto,
  type ScoringRuleInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'scoring-rules'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('crm.scoring-rule.create'), ctx.can('crm.scoring-rule.update'), ctx.can('crm.scoring-rule.delete')])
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

const sourceOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListSources, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], sourceChoices] = await Promise.all([
    can(ctx),
    sourceOptions(ctx),
  ])
  const fields = [
    { value: 'name', label: __('Ad') },
    { value: 'sourceId', label: __('Kaynak'), options: sourceChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageScoringRules, { grid })
  return respond.view('crm::scoring-rules/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.name, optionLabel(ScoringRuleCriterionOptions, d.criterion), optionLabel(sourceChoices, d.sourceId), optionLabel(ScoringRuleIndustryOptions, d.industry), optionLabel(ScoringRuleCompanySizeOptions, d.companySize), d.minActivities === null ? '' : String(d.minActivities)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  criterion: string
  sourceId: string
  industry: string
  companySize: string
  minActivities: string
  points: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: ScoringRuleDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [sourceChoices] = await Promise.all([sourceOptions(ctx)])
  return respond.view(
    'crm::scoring-rules/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni puanlama kuralı'),
      number: record ? record.name : '',
      values,
      options: {
        criterion: ScoringRuleCriterionOptions,
        sourceId: withCurrent(sourceChoices, values.sourceId),
        industry: ScoringRuleIndustryOptions,
        companySize: ScoringRuleCompanySizeOptions,
      },
      editable: record ? canUpdate : canCreate,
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

const valuesOf = (d: ScoringRuleDto): Values => ({
  name: d.name,
  criterion: d.criterion ?? '',
  sourceId: d.sourceId ?? '',
  industry: d.industry ?? '',
  companySize: d.companySize ?? '',
  minActivities: d.minActivities === null ? '' : String(d.minActivities),
  points: d.points === null ? '' : String(d.points),
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  criterion: str(ctx.body.criterion),
  sourceId: str(ctx.body.sourceId),
  industry: str(ctx.body.industry),
  companySize: str(ctx.body.companySize),
  minActivities: str(ctx.body.minActivities),
  points: str(ctx.body.points),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    ...(v.criterion ? { criterion: v.criterion } : {}),
    ...(v.sourceId ? { sourceId: v.sourceId } : {}),
    ...(v.industry ? { industry: v.industry } : {}),
    ...(v.companySize ? { companySize: v.companySize } : {}),
    ...(v.minActivities ? { minActivities: Number(v.minActivities) } : {}),
    ...(v.points ? { points: Number(v.points) } : {}),
    active: v.active === 'true',
  }) as ScoringRuleInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  criterion: 'source',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateScoringRule, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetScoringRule, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetScoringRule, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateScoringRule, {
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
  const record = await ctx.queries.ask(GetScoringRule, { id: ctx.params.id! })
  return respond.view('crm::scoring-rules/delete', {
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
    await ctx.commands.dispatch(DeleteScoringRule, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetScoringRule, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
