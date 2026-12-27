/** Destek · Ekip üyeleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTeamMember,
  DeleteTeamMember,
  GetTeamMember,
  ListTeamMembers,
  UpdateTeamMember,
  ListTeams,
  ListTeamMemberLinkChoices,
  type TeamMemberDto,
  type TeamMemberInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'team-members'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('helpdesk.team-member.create'), ctx.can('helpdesk.team-member.update'), ctx.can('helpdesk.team-member.delete')])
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
    (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTeamMemberLinkChoices, { source: 'baseUser' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate], teamChoices, baseUserChoices] = await Promise.all([
    ctx.queries.ask(ListTeamMembers, {}),
    can(ctx),
    teamOptions(ctx),
    baseUserOptions(ctx),
  ])
  return respond.view('helpdesk::team-members/index', {
    canCreate,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [optionLabel(teamChoices, d.teamId), optionLabel(baseUserChoices, d.userId), d.takesTickets ? __('Evet') : __('Hayır')],
      })),
      [
        { value: 'teamId', label: __('Ekip'), text: (r) => r.cells[0]! },
        { value: 'userId', label: __('Kullanıcı'), text: (r) => r.cells[1]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  teamId: string
  userId: string
  takesTickets: string
}

async function form(
  ctx: HttpRequestContext,
  record: TeamMemberDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [teamChoices, baseUserChoices] = await Promise.all([teamOptions(ctx), baseUserOptions(ctx)])
  return respond.view(
    'helpdesk::team-members/form',
    {
      record: record ?? null,
      title: record ? __('Ekip üyesi') : __('Yeni ekip üyesi'),
      number: record ? '' : '',
      values,
      options: {
        teamId: withCurrent(teamChoices, values.teamId),
        userId: withCurrent(baseUserChoices, values.userId),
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

const valuesOf = (d: TeamMemberDto): Values => ({
  teamId: d.teamId ?? '',
  userId: d.userId ?? '',
  takesTickets: d.takesTickets ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  teamId: str(ctx.body.teamId),
  userId: str(ctx.body.userId),
  takesTickets: flag(ctx.body.takesTickets) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.teamId ? { teamId: v.teamId } : {}),
    ...(v.userId ? { userId: v.userId } : {}),
    takesTickets: v.takesTickets === 'true',
  }) as TeamMemberInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  takesTickets: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateTeamMember, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTeamMember, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTeamMember, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateTeamMember, {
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
  const record = await ctx.queries.ask(GetTeamMember, { id: ctx.params.id! })
  return respond.view('helpdesk::team-members/delete', {
    record,
    title: __('Ekip üyesi'),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteTeamMember, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetTeamMember, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
