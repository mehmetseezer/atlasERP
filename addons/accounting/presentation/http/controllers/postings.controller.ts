/** Genel muhasebe · Fişler · Eşlenemeyen olaylar: gerekçe, yeniden işleme ve kapsam dışı bırakma. */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPostingEvent,
  ReprocessPostingEvents,
  SkipPostingEvent,
  PagePostingEvents,
  type PostingEventDto,
  type PostingStatusDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, type FormFailure } from '../form-errors.ts'
import { EVENT_TYPE, POSTING_STATUS } from '../labels.ts'

const failureOf = (error: unknown): FormFailure =>
  error instanceof AuthorizationError ? { message: error.message, fields: {} } : formFailure(error)

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'document', label: 'Belge' },
  { value: 'event', label: 'Olay', options: Object.entries(EVENT_TYPE).map(([value, label]) => ({ value, label })) },
])

async function listPage(
  ctx: HttpRequestContext,
  extra: { saved?: string; failure?: FormFailure },
  httpStatus?: number
): Promise<HttpResponse> {
  const requested = str(ctx.query.status)
  const status = (POSTING_STATUS[requested] ? requested : 'failed') as PostingStatusDto
  const grid = pageRequest(ctx.query, FIELDS)
  const [page, canManage] = await Promise.all([
    ctx.queries.ask(PagePostingEvents, { status, grid }),
    ctx.can('accounting.mapping.manage'),
  ])
  const all = ctx.url('postings.index')
  return respond.view(
    'accounting::postings/index',
    {
      ...extra,
      status,
      canReprocess: canManage && status === 'failed' && (page.total > 0 || !!grid.term),
      canRules: canManage,
      active: POSTING_STATUS[status]!.text,
      views: Object.entries(POSTING_STATUS).map(([value, b]) => ({
        label: b.text,
        href: `${all}?status=${value}`,
        active: value === status,
      })),
      ...pageGrid(grid, page, FIELDS, (e) => ({
        document: e.source.no,
        event: EVENT_TYPE[e.eventType] ?? e.eventType,
        date: dmy(e.date),
        error: e.error,
        href: ctx.url('postings.show', { id: e.id }),
        entry: e.entryId ? ctx.url('entries.show', { id: e.entryId }) : '',
      })),
      links: { reprocess: ctx.url('postings.reprocess-all'), rules: ctx.url('mapping.index') },
    },
    httpStatus
  )
}

export function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [posted, failed] = [Number(ctx.query.posted), Number(ctx.query.failed)]
  const done = ctx.query.posted !== undefined && Number.isInteger(posted) && Number.isInteger(failed)
  return listPage(
    ctx,
    done
      ? { saved: __('{posted} olayın fişi oluştu{failed}.', { posted, failed: failed ? __(', {failed} olay hâlâ eşlenemiyor', { failed }) : '' }) }
      : {}
  )
}

export async function reprocessAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const r = await ctx.commands.dispatch(ReprocessPostingEvents, {})
    return respond.redirect(`${ctx.url('postings.index')}?posted=${r.posted}&failed=${r.failed}`)
  } catch (error) {
    return listPage(ctx, { failure: failureOf(error) }, 422)
  }
}

async function page(
  ctx: HttpRequestContext,
  doc: PostingEventDto,
  extra: { saved?: string; failure?: FormFailure },
  status?: number
): Promise<HttpResponse> {
  const canManage = await ctx.can('accounting.mapping.manage')
  return respond.view(
    'accounting::postings/show',
    {
      doc,
      ...extra,
      badge: POSTING_STATUS[doc.status],
      text: { event: EVENT_TYPE[doc.eventType] ?? doc.eventType, date: dmy(doc.date) },
      canReprocess: canManage && doc.status !== 'posted',
      canSkip: canManage && doc.status === 'failed',
      reason: str(ctx.body.reason),
      links: {
        index: ctx.url('postings.index'),
        rules: canManage ? ctx.url('mapping.index') : '',
        reprocess: ctx.url('postings.reprocess', { id: doc.id }),
        skip: ctx.url('postings.skip', { id: doc.id }),
        entry: doc.entryId ? ctx.url('entries.show', { id: doc.entryId }) : '',
      },
    },
    status
  )
}
const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetPostingEvent, { id: ctx.params.id! })

const SAVED: Record<string, string> = translated({
  posted: 'Olay yeniden işlendi; fişi oluştu.',
  failed: 'Olay yeniden işlendi; fiş yine oluşmadı. Gerekçe aşağıda.',
  skipped: 'Olay kapsam dışı.',
})
export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const saved = SAVED[str(ctx.query.saved)]
  return page(ctx, await load(ctx), saved ? { saved } : {})
}

export async function reprocess(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    const r = await ctx.commands.dispatch(ReprocessPostingEvents, { ids: [id] })
    const saved = r.posted ? 'posted' : r.skipped ? 'skipped' : 'failed'
    return respond.redirect(`${ctx.url('postings.show', { id })}?saved=${saved}`)
  } catch (error) {
    return page(ctx, await load(ctx), { failure: failureOf(error) }, 422)
  }
}

export async function skip(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await ctx.commands.dispatch(SkipPostingEvent, {
      id,
      version: Number(ctx.body.version),
      reason: str(ctx.body.reason),
    })
    return respond.redirect(`${ctx.url('postings.show', { id })}?saved=skipped`)
  } catch (error) {
    return page(ctx, await load(ctx), { failure: failureOf(error) }, 422)
  }
}
