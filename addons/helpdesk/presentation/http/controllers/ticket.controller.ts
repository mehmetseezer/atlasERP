/** Destek · Biletler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTicket,
  DeleteTicket,
  GetTicket,
  ListTickets,
  UpdateTicket,
  TakeTicket,
  WaitTicket,
  ResumeTicket,
  ResolveTicket,
  ReopenTicket,
  CloseTicket,
  CancelTicket,
  TicketMachine,
  TicketChannelOptions,
  TicketPriorityOptions,
  ListCategories,
  ListTeams,
  ListTicketLinkChoices,
  GetTicketCustomFields,
  GetTicketWork,
  SuggestArticles,
  TicketPanel,
  ListMacros,
  ListTicketMessages,
  ListTicketSlas,
  MacroNextStatusOptions,
  PageTickets,
  type ArticleDto,
  type TicketDto,
  type TicketInput,
  type TicketListName,
} from '../../../contracts/index.ts'
import { fillTemplate } from '../../../application/messages.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { messageView, slaBadge, slaFigures } from '../ticket-view.ts'
import { workView } from '../ticket-work-view.ts'

const PREFIX = 'tickets'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('helpdesk.ticket.create'), ctx.can('helpdesk.ticket.update'), ctx.can('helpdesk.ticket.delete')])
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

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: __('Ben') }, ...options]

const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTicketLinkChoices, { source: 'contactsPartner' }))
const categoryOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCategories, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const teamOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTicketLinkChoices, { source: 'baseUser' }))
const ticketOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTickets, {})).map((d) => ({ value: d.id, label: [d.number, d.subject].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => TicketMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'take': TakeTicket,
  'wait': WaitTicket,
  'resume': ResumeTicket,
  'resolve': ResolveTicket,
  'reopen': ReopenTicket,
  'close': CloseTicket,
  'cancel': CancelTicket,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: TicketDto) {
  const allowed = await Promise.all(TicketMachine.transitions.map((t) => ctx.can(`helpdesk.ticket.${t.id}`)))
  return {
    steps: processSteps(TicketMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(TicketMachine, record.status) },
    actions: TicketMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          disabled: !ready,
          title: ready ? t.label : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('helpdesk.ticket.report'), ctx.can('helpdesk.ticket.export')])
  return [
    ...(canReport ? [{ text: __('Bilet raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri ve "yalnızca benimkiler" süzgeci */
export function ticketViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'board', text: __('Bilet panosu'), icon: 'ti ti-layout-kanban' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    ...(current === 'index' ? [] : [{ text: mine ? __('Tümünü göster') : __('Yalnızca benimkiler'), icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) }]),
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const ticketMine = <T extends { readonly assigneeId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.assigneeId === ctx.userId) : rows

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetTicketCustomFields, {})
  if (!definitions.length) return undefined
  const body = ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  return Object.fromEntries(
    definitions.map((d) => {
      const raw = body[d.code]
      if (d.type === 'multiselect') return [d.code, Array.isArray(raw) ? raw : raw ? [raw] : []]
      return [d.code, Array.isArray(raw) ? raw.at(-1) : (raw ?? null)]
    })
  )
}

async function customSection(ctx: HttpRequestContext, id: string | undefined, given: Record<string, unknown> | undefined, failure: FormFailure | undefined) {
  const { definitions, values } = await ctx.queries.ask(GetTicketCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


type Scope = TicketListName
const SCOPES: Readonly<Record<Scope, string>> = translated({ all: 'Tüm biletler', mine: 'Biletlerim', team: 'Ekibimin biletleri', unassigned: 'Atanmamış biletler' })

export const index = (ctx: HttpRequestContext) => list(ctx, 'all')
export const scope = (name: Scope) => (ctx: HttpRequestContext) => list(ctx, name)

async function list(ctx: HttpRequestContext, name: Scope): Promise<HttpResponse> {
  const [[canCreate], reports, contactsPartnerChoices, teamChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    contactsPartnerOptions(ctx),
    teamOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Bilet no') },
    { value: 'subject', label: __('Konu') },
    { value: 'partnerId', label: __('Müşteri'), options: contactsPartnerChoices },
    { value: 'teamId', label: __('Ekip'), options: teamChoices },
    { value: 'assigneeId', label: __('Atanan'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageTickets, { list: name, grid })
  const slas = await ctx.queries.ask(ListTicketSlas, { ticketIds: page.rows.map((d) => d.id) })
  const sla = new Map(slas.map((x) => [x.ticketId, x]))
  return respond.view('helpdesk::tickets/index', {
    title: SCOPES[name],
    canCreate,
    views: name === 'all' ? ticketViews(ctx, 'index') : [{ text: __('Tüm biletler'), icon: 'ti ti-list', href: ctx.url(`${PREFIX}.index`) }, { text: __('Bilet panosu'), icon: 'ti ti-layout-kanban', href: ctx.url(`${PREFIX}.board`) }],
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, d.subject, optionLabel(contactsPartnerChoices, d.partnerId) || d.requesterName || d.requesterEmail, optionLabel(TicketPriorityOptions, d.priority), optionLabel(teamChoices, d.teamId), optionLabel(baseUserChoices, d.assigneeId), statusLabel(d.status)],
      tone: stateTone(TicketMachine, d.status),
      sla: slaBadge(sla.get(d.id), d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  subject: string
  description: string
  channel: string
  partnerId: string
  requesterName: string
  requesterEmail: string
  categoryId: string
  priority: string
  teamId: string
  assigneeId: string
  tags: string
  relatedTicketId: string
  custom?: Record<string, unknown> | undefined
}

interface Extra {
  failure?: FormFailure
  saved?: string
  /** Hata alan yanıt; yazılan metin kaybolmaz */
  reply?: { readonly body: string; readonly status: string; readonly articleId?: string }
  /** Hata alan süre, birleştirme ya da puan formundaki değerler */
  draft?: Readonly<Record<string, string>>
}

/** Yanıt bölümü: seçilen şablon alanları doldurularak gelir. İzin yoksa null. */
async function replyForm(ctx: HttpRequestContext, record: TicketDto, draft: Extra['reply'], articles: readonly ArticleDto[]) {
  if (!(await ctx.can('helpdesk.ticket.reply'))) return null
  const [readsMacros, canWait, canResolve] = await Promise.all([ctx.can('helpdesk.macro.read'), ctx.can('helpdesk.ticket.wait'), ctx.can('helpdesk.ticket.resolve')])
  const macros = readsMacros ? (await ctx.queries.ask(ListMacros, {})).filter((m) => m.active) : []
  const picked = draft ? undefined : macros.find((m) => m.id === ctx.query.macro)
  const article = draft ? undefined : articles.find((a) => a.isPublic && a.id === ctx.query.article)
  const canAnswer = record.status !== 'closed' && record.status !== 'cancelled'
  const statuses = MacroNextStatusOptions.filter((o) => (o.value === 'resolved' ? canResolve : canWait && record.status !== 'resolved'))
  return {
    macros: canAnswer ? macros.map((m) => ({ value: m.id, label: m.name })) : [],
    macro: picked?.id ?? '',
    body: draft?.body ?? article?.body ?? (picked ? fillTemplate(picked.body, { musteri: record.requesterName, bilet: record.number, konu: record.subject }) : ''),
    status: draft?.status ?? (statuses.some((o) => o.value === picked?.nextStatus) ? picked!.nextStatus! : ''),
    articleId: draft?.articleId ?? article?.id ?? '',
    statuses: canAnswer ? statuses : [],
    canAnswer,
    hint: !canAnswer ? __('Kapalı bilete yalnızca iç not eklenir') : record.requesterEmail ? __('Yanıt {requesterEmail} adresine e-postayla gider; iç not gitmez', { requesterEmail: record.requesterEmail }) : __('Talep edenin e-postası yok: yanıt yalnızca bilette kalır'),
  }
}

/** Bilete uyan makaleler; müşteriyle paylaşılabilen makale yanıta eklenir. */
async function knowledge(ctx: HttpRequestContext, record: TicketDto, articles: readonly ArticleDto[], canAnswer: boolean) {
  const solved = record.status === 'resolved' || record.status === 'closed'
  return {
    articles: articles.map((a) => ({
      number: a.number,
      title: a.title,
      href: ctx.url('articles.show', { id: a.id }),
      use: a.isPublic && canAnswer ? `${ctx.url(`${PREFIX}.show`, { id: record.id })}?article=${a.id}` : '',
    })),
    create: solved && (await ctx.can('helpdesk.article.create')) ? `${ctx.url('articles.new')}?ticket=${record.id}` : '',
  }
}

async function form(
  ctx: HttpRequestContext,
  record: TicketDto | undefined,
  values: Partial<Values>,
  extra: Extra,
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [contactsPartnerChoices, categoryChoices, teamChoices, baseUserChoices, ticketChoices] = await Promise.all([contactsPartnerOptions(ctx), categoryOptions(ctx), teamOptions(ctx), baseUserOptions(ctx), ticketOptions(ctx)])
  const open = !record || (TicketMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(TicketPanel, { ticketId: record.id, status: record.status }) : []
  const articles = record && (await ctx.can('helpdesk.article.read')) ? await ctx.queries.ask(SuggestArticles, { ticketId: record.id }) : []
  const [slas, messages, reply, work] = record
    ? await Promise.all([ctx.queries.ask(ListTicketSlas, { ticketId: record.id }), ctx.queries.ask(ListTicketMessages, { ticketId: record.id }), replyForm(ctx, record, extra.reply, articles), ctx.queries.ask(GetTicketWork, { ticketId: record.id })])
    : [[], [], null, null]
  return respond.view(
    'helpdesk::tickets/form',
    {
      record: record ?? null,
      title: record ? record.subject : __('Yeni bilet'),
      number: record ? record.number : '',
      values,
      options: {
        channel: TicketChannelOptions,
        partnerId: withCurrent(contactsPartnerChoices, values.partnerId),
        categoryId: withCurrent(categoryChoices, values.categoryId),
        priority: TicketPriorityOptions,
        teamId: withCurrent(teamChoices, values.teamId),
        assigneeId: withCurrent(withMe(ctx, baseUserChoices), values.assigneeId),
        relatedTicketId: withCurrent(ticketChoices, values.relatedTicketId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && record.status === TicketMachine.initial,
      ...flow,
      figs: slaFigures(slas[0]),
      messages: messages.map(messageView),
      reply,
      work: record && work ? await workView(ctx, record, work, baseUserChoices, extra.draft ?? {}) : null,
      knowledge: record ? await knowledge(ctx, record, articles, !!reply?.canAnswer) : null,
      panels,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      saved: extra.saved,
      failure: extra.failure,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        show: record ? ctx.url(`${PREFIX}.show`, { id: record.id }) : '',
        reply: record ? ctx.url(`${PREFIX}.reply`, { id: record.id }) : '',
        resend: (messageId: string) => (record ? ctx.url(`${PREFIX}.resend`, { id: record.id, messageId }) : ''),
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: TicketDto): Values => ({
  subject: d.subject,
  description: d.description,
  channel: d.channel ?? '',
  partnerId: d.partnerId ?? '',
  requesterName: d.requesterName,
  requesterEmail: d.requesterEmail,
  categoryId: d.categoryId ?? '',
  priority: d.priority ?? '',
  teamId: d.teamId ?? '',
  assigneeId: d.assigneeId ?? '',
  tags: d.tags,
  relatedTicketId: d.relatedTicketId ?? '',
})

const read = (ctx: HttpRequestContext): Values => ({
  subject: str(ctx.body.subject),
  description: str(ctx.body.description),
  channel: str(ctx.body.channel),
  partnerId: str(ctx.body.partnerId),
  requesterName: str(ctx.body.requesterName),
  requesterEmail: str(ctx.body.requesterEmail),
  categoryId: str(ctx.body.categoryId),
  priority: str(ctx.body.priority),
  teamId: str(ctx.body.teamId),
  assigneeId: str(ctx.body.assigneeId),
  tags: str(ctx.body.tags),
  relatedTicketId: str(ctx.body.relatedTicketId),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    subject: v.subject,
    description: v.description,
    ...(v.channel ? { channel: v.channel } : {}),
    ...(v.partnerId ? { partnerId: v.partnerId } : {}),
    requesterName: v.requesterName,
    requesterEmail: v.requesterEmail,
    ...(v.categoryId ? { categoryId: v.categoryId } : {}),
    ...(v.priority ? { priority: v.priority } : {}),
    ...(v.teamId ? { teamId: v.teamId } : {}),
    ...(v.assigneeId ? { assigneeId: v.assigneeId } : {}),
    tags: v.tags,
    ...(v.relatedTicketId ? { relatedTicketId: v.relatedTicketId } : {}),
    ...(v.custom ? { custom: v.custom } : {}),
  }) as TicketInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  channel: 'phone',
  partnerId: str(ctx.query.partnerId),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateTicket, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTicket, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

/** Yanıt ve yeniden gönderme hatası kayıt sayfasında gösterilir. */
export async function ticketPage(ctx: HttpRequestContext, extra: Extra, status?: number): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTicket, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), extra, status)
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTicket, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateTicket, {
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
  const record = await ctx.queries.ask(GetTicket, { id: ctx.params.id! })
  return respond.view('helpdesk::tickets/delete', {
    record,
    title: record.subject,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetTicket, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
      })
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteTicket, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetTicket, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
