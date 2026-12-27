/** Destek · Makaleler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateArticle,
  DeleteArticle,
  GetArticle,
  PageArticles,
  UpdateArticle,
  PublishArticle,
  ArchiveArticle,
  ArticleMachine,
  ListCategories,
  GetTicket,
  ListTicketMessages,
  type ArticleDto,
  type ArticleInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'articles'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('helpdesk.article.create'), ctx.can('helpdesk.article.update'), ctx.can('helpdesk.article.delete')])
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

const categoryOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCategories, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const statusLabel = (id: string) => ArticleMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'publish': PublishArticle,
  'archive': ArchiveArticle,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: ArticleDto) {
  const allowed = await Promise.all(ArticleMachine.transitions.map((t) => ctx.can(`helpdesk.article.${t.id}`)))
  return {
    steps: processSteps(ArticleMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(ArticleMachine, record.status) },
    actions: ArticleMachine.transitions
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
  const [canExport] = await Promise.all([ctx.can('helpdesk.article.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, categoryChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    categoryOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Makale no') },
    { value: 'title', label: __('Başlık') },
    { value: 'categoryId', label: __('Kategori'), options: categoryChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageArticles, { grid })
  return respond.view('helpdesk::articles/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, d.title, optionLabel(categoryChoices, d.categoryId), d.isPublic ? __('Evet') : __('Hayır'), String(d.helpfulCount), statusLabel(d.status)],
      tone: stateTone(ArticleMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  title: string
  categoryId: string
  body: string
  isPublic: string
}

async function form(
  ctx: HttpRequestContext,
  record: ArticleDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [categoryChoices] = await Promise.all([categoryOptions(ctx)])
  const open = !record || (ArticleMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'helpdesk::articles/form',
    {
      record: record ?? null,
      title: record ? record.title : __('Yeni makale'),
      number: record ? record.number : '',
      values,
      options: {
        categoryId: withCurrent(categoryChoices, values.categoryId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { helpfulCount: String(record.helpfulCount) } : {},
      deletable: !!record && canDelete && record.status === ArticleMachine.initial,
      ...flow,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: ArticleDto): Values => ({
  title: d.title,
  categoryId: d.categoryId ?? '',
  body: d.body,
  isPublic: d.isPublic ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  title: str(ctx.body.title),
  categoryId: str(ctx.body.categoryId),
  body: str(ctx.body.body),
  isPublic: flag(ctx.body.isPublic) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    title: v.title,
    ...(v.categoryId ? { categoryId: v.categoryId } : {}),
    body: v.body,
    isPublic: v.isPublic === 'true',
  }) as ArticleInput

/** Yeni kayıt formunda dolu gelen değerler */
async function defaults(ctx: HttpRequestContext): Promise<Partial<Values>> {
  const ticketId = str(ctx.query.ticket)
  if (!ticketId || !(await ctx.can('helpdesk.ticket.read'))) return { isPublic: '' }
  // Çözülen biletten makale: sorun talepten, çözüm son temsilci yanıtından gelir; kişi bilgisi eklenmez.
  const [ticket, messages] = await Promise.all([ctx.queries.ask(GetTicket, { id: ticketId }), ctx.queries.ask(ListTicketMessages, { ticketId })])
  const problem = ticket.description || messages.find((m) => m.authorType === 'customer')?.body || ''
  const solution = messages.filter((m) => m.authorType === 'agent' && !m.isInternal).at(-1)?.body ?? ''
  return { title: ticket.subject, categoryId: ticket.categoryId ?? '', isPublic: '', body: __('Sorun:\n{problem}\n\nÇözüm:\n{solution}', { problem, solution }).slice(0, 20_000) }
}

export const create = async (ctx: HttpRequestContext) => form(ctx, undefined, await defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateArticle, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetArticle, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetArticle, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateArticle, {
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
  const record = await ctx.queries.ask(GetArticle, { id: ctx.params.id! })
  return respond.view('helpdesk::articles/delete', {
    record,
    title: record.title,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetArticle, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteArticle, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetArticle, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
