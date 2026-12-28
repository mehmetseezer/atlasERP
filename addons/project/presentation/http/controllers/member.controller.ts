/** Proje · Ekip ve ücretler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateMember,
  DeleteMember,
  GetMember,
  ListMembers,
  UpdateMember,
  ListProjects,
  ListMemberLinkChoices,
  type MemberDto,
  type MemberInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { afterSave, fromProject, placeOf, tabUrl } from '../place.ts'

const PREFIX = 'members'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('project.member.create'), ctx.can('project.member.update'), ctx.can('project.member.delete')])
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

const projectOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListProjects, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListMemberLinkChoices, { source: 'baseUser' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate], projectChoices, baseUserChoices] = await Promise.all([
    ctx.queries.ask(ListMembers, {}),
    can(ctx),
    projectOptions(ctx),
    baseUserOptions(ctx),
  ])
  return respond.view('project::members/index', {
    canCreate,
    seesCost: await ctx.can('project.cost.read'),
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [optionLabel(projectChoices, d.projectId), optionLabel(baseUserChoices, d.userId), d.role, money(d.billRate), money(d.costRate)],
      })),
      [
        { value: 'projectId', label: __('Proje'), text: (r) => r.cells[0]! },
        { value: 'userId', label: __('Kullanıcı'), text: (r) => r.cells[1]! },
        { value: 'role', label: __('Projedeki görevi'), text: (r) => r.cells[2]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  projectId: string
  userId: string
  role: string
  billRate: string
  costRate: string
}

async function form(
  ctx: HttpRequestContext,
  record: MemberDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [projectChoices, baseUserChoices] = await Promise.all([projectOptions(ctx), baseUserOptions(ctx)])
  return respond.view(
    'project::members/form',
    {
      record: record ?? null,
      title: record ? optionLabel(baseUserChoices, record.userId) || __('Ekip üyesi') : __('Yeni ekip üyesi'),
      number: '',
      seesCost: await ctx.can('project.cost.read'),
      values,
      options: {
        projectId: withCurrent(projectChoices, values.projectId),
        userId: withCurrent(baseUserChoices, values.userId),
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      ...extra,
      place: await placeOf(ctx, values.projectId, 'team', { route: `${PREFIX}.index`, label: __('Ekip ve ücretler') }),
      returns: fromProject(ctx) ? 'project' : '',
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: MemberDto): Values => ({
  projectId: d.projectId ?? '',
  userId: d.userId ?? '',
  role: d.role,
  billRate: d.billRate ?? '',
  costRate: d.costRate ?? '',
})

const read = (ctx: HttpRequestContext): Values => ({
  projectId: str(ctx.body.projectId),
  userId: str(ctx.body.userId),
  role: str(ctx.body.role),
  billRate: str(ctx.body.billRate),
  costRate: str(ctx.body.costRate),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.projectId ? { projectId: v.projectId } : {}),
    ...(v.userId ? { userId: v.userId } : {}),
    role: v.role,
    ...(v.billRate ? { billRate: v.billRate } : {}),
    ...(v.costRate ? { costRate: v.costRate } : {}),
  }) as MemberInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, { projectId: str(ctx.query.projectId) }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateMember, inputOf(v))
    return respond.redirect(afterSave(ctx, record.projectId, 'team', ctx.url(`${PREFIX}.show`, { id: record.id })))
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMember, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMember, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateMember, {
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
  const record = await ctx.queries.ask(GetMember, { id: ctx.params.id! })
  return respond.view('project::members/delete', {
    record,
    title: record.role || __('Ekip üyesi'),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMember, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(DeleteMember, { id: ctx.params.id! })
    return respond.redirect(tabUrl(ctx, record.projectId, 'team'))
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
