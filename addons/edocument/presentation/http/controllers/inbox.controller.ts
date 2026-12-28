/** e-Belge · Gelen: e-Fatura ve e-İrsaliye listeleri, kayıt, yanıt ve dönüştürme. */
import { AuthorizationError, __, translated, decimalText } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ConvertInbox,
  GetInboxConversion,
  GetInboxDocument,
  GetInboxPdf,
  GetInboxXml,
  IgnoreInbox,
  PageInbox,
  RespondInbox,
  SyncInbox,
  type InboxDetailDto,
  type InboxDocumentDto,
  type InboxKindDto,
  type InboxPageFilter,
} from '../../../contracts/index.ts'
import { contentView } from '../../../application/content-view.ts'
import { dateTime, dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { INBOX_STATUS, INVOICE_TYPE, KIND, PROFILE } from '../labels.ts'
import { left, nextWork } from '../work.ts'

const failureOf = (error: unknown): FormFailure =>
  error instanceof AuthorizationError ? { message: error.message, fields: {} } : formFailure(error)

const VIEWS: ReadonlyArray<{ key: NonNullable<InboxPageFilter['view']> | ''; label: string }> = translated([
  { key: '', label: 'Tümü' },
  { key: 'todo', label: 'İşlem bekleyen' },
  { key: 'waiting', label: 'Yanıt bekleyen' },
  { key: 'converted', label: 'Dönüştürülen' },
  { key: 'rejected', label: 'Reddedilen' },
  { key: 'ignored', label: 'Yok sayılan' },
])
const FIELDS = translated([
  { value: 'no', label: 'Belge no' },
  { value: 'sender', label: 'Gönderen' },
  { value: 'vkn', label: 'VKN / TCKN' },
])
const TITLES: Record<InboxKindDto, string> = translated({ efatura: 'Gelen e-Faturalar', eirsaliye: 'Gelen e-İrsaliyeler' })

function responseBadge(d: InboxDocumentDto): { text: string; variant: string } | null {
  switch (d.responseState) {
    case '':
      return null
    case 'waiting':
      return { text: __('Yanıt bekliyor, {daysLeft}', { daysLeft: left(d.daysLeft ?? 0) }), variant: (d.daysLeft ?? 0) <= 2 ? 'warning' : 'info' }
    case 'failed':
      return { text: __('Yanıt iletilemedi'), variant: 'danger' }
    case 'queued':
      return { text: __('Yanıt iletiliyor'), variant: 'info' }
    case 'expired':
      return { text: __('Süre doldu, kabul sayıldı'), variant: 'neutral' }
    default:
      return d.response === 'rejected' ? { text: __('Reddedildi'), variant: 'danger' } : { text: __('Kabul edildi'), variant: 'success' }
  }
}

async function listPage(ctx: HttpRequestContext, kind: InboxKindDto, extra: { saved?: string; failure?: FormFailure } = {}, status?: number) {
  const view = VIEWS.find((v) => v.key === str(ctx.query.view)) ?? VIEWS[0]!
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageInbox, { kind, ...(view.key ? { view: view.key } : {}), grid })
  const base = ctx.url(`inbox-${kind}.index`)
  return respond.view(
    'edocument::inbox/index',
    {
      ...extra,
      kind,
      title: TITLES[kind],
      active: view.label,
      views: VIEWS.map((v) => ({ label: v.label, href: v.key ? `${base}?view=${v.key}` : base, active: v === view })),
      syncedAt: dateTime(page.syncedAt),
      syncError: page.syncError,
      ...pageGrid(grid, page, FIELDS, (d) => ({
        no: d.documentNo,
        received: dateTime(d.receivedAt),
        sender: d.senderName,
        vkn: d.senderVkn,
        profile: PROFILE[d.profile] ?? d.profile,
        total: `${trMoney(d.total)} ${d.currencyCode}`,
        response: responseBadge(d),
        badge: INBOX_STATUS[d.status],
        href: ctx.url(`inbox-${kind}.show`, { id: d.id }),
      })),
      links: { sync: ctx.url(`inbox-${kind}.sync`) },
    },
    status
  )
}
export const index = (kind: InboxKindDto) => (ctx: HttpRequestContext) =>
  listPage(ctx, kind, ctx.query.syncing === '1' ? { saved: __('Gelen belgeler alınıyor; birkaç saniye sonra sayfayı yenileyin.') } : {})
export const sync = (kind: InboxKindDto) => async (ctx: HttpRequestContext) => {
  try {
    await ctx.commands.dispatch(SyncInbox, {})
    return respond.redirect(`${ctx.url(`inbox-${kind}.index`)}?syncing=1`)
  } catch (error) {
    return listPage(ctx, kind, { failure: failureOf(error) }, 422)
  }
}

interface Extra {
  saved?: string
  failure?: FormFailure
  warnings?: readonly string[]
}
/** Formdaki `line_0`, `line_1`… satırları */
const formLines = (ctx: HttpRequestContext) => {
  const out: Array<{ lineNo: string; index: number }> = []
  for (let i = 0; typeof ctx.body[`line_${i}`] === 'string'; i++) out.push({ lineNo: str(ctx.body[`line_${i}`]), index: i })
  return out
}

type StepState = 'done' | 'current' | 'todo'
/** Gelen belgenin yolu; yok sayılan ve reddedilen belge kayda alınmaz */
function stepsOf(doc: InboxDetailDto): Array<{ label: string; state: StepState }> {
  if (doc.status === 'ignored') return []
  const steps: Array<{ label: string; done: boolean }> = [{ label: __('Geliş'), done: true }]
  if (doc.responseState) steps.push({ label: doc.response === 'rejected' ? __('Ret yanıtı') : __('Yanıt'), done: doc.responseState !== 'waiting' && doc.responseState !== 'failed' })
  if (doc.response !== 'rejected') steps.push({ label: __('Kayıt'), done: doc.status === 'converted' })
  const at = steps.findIndex((s) => !s.done)
  return steps.map(({ label, done }, i) => ({ label, state: done ? 'done' : i === at ? 'current' : 'todo' }))
}

async function page(ctx: HttpRequestContext, doc: InboxDetailDto, extra: Extra, status?: number): Promise<HttpResponse> {
  const [mayRespond, mayConvert] = await Promise.all([ctx.can('edocument.inbox.respond'), ctx.can('edocument.inbox.convert')])
  const conversion = mayConvert && doc.canConvert ? await ctx.queries.ask(GetInboxConversion, { id: doc.id }) : null
  const content = contentView(doc.content)
  const url = (name: string) => ctx.url(`inbox-${doc.kind}.${name}`, { id: doc.id })
  const posted = 'version' in ctx.body
  // Yanıt bekleyen belge kabul ve kayıt işlemlerini tek düğmede toplar.
  const canAccept = mayRespond && doc.canRespond
  const next = !conversion && !(mayRespond && doc.canRespond) ? await nextWork(ctx, doc.id) : null
  const same = conversion?.candidates.find((c) => c.sameNumber)
  const badge = responseBadge(doc)
  const answered = doc.responseState && doc.responseState !== 'waiting'
  const rejectedText = doc.responseLines
    .filter((l) => /[1-9]/.test(l.rejected))
    .map((l) => __('satır {lineNo}: {replace}', { lineNo: l.lineNo, replace: decimalText(l.rejected.replace(/\.?0+$/, '')) }))
    .join(', ')
  return respond.view(
    'edocument::inbox/show',
    {
      doc,
      ...extra,
      warnings: extra.warnings ?? [],
      kindLabel: __('Gelen {kind}', { kind: KIND[doc.kind] }),
      badge: INBOX_STATUS[doc.status],
      steps: stepsOf(doc),
      next,
      meta: [
        { icon: 'ti ti-calendar', text: dmy(doc.issueDate) },
        ...(doc.kind === 'efatura' ? [{ icon: 'ti ti-coins', text: `${trMoney(doc.total)} ${doc.currencyCode}` }] : []),
        { icon: 'ti ti-file-invoice', text: `${PROFILE[doc.profile] ?? doc.profile} · ${INVOICE_TYPE[doc.documentType] ?? doc.documentType}` },
        { icon: 'ti ti-inbox', text: __('Geliş {receivedAt}', { receivedAt: dateTime(doc.receivedAt) }) },
        ...(doc.responseState === 'waiting' && badge ? [{ icon: 'ti ti-clock', text: badge.text }] : []),
      ],
      response: answered
        ? [
            { label: __('Durum'), value: badge!.text },
            ...(doc.respondedAt ? [{ label: __('Yanıt zamanı'), value: dateTime(doc.respondedAt) }] : []),
            ...(doc.responseReason ? [{ label: __('Gerekçe'), value: doc.responseReason }] : []),
            ...(rejectedText && doc.response === 'accepted' ? [{ label: __('Reddedilen miktar'), value: rejectedText }] : []),
            ...(doc.responseError ? [{ label: __('Hata'), value: doc.responseError }] : []),
          ]
        : null,
      canRespond: mayRespond && doc.canRespond,
      deadlineText: __('Son yanıt günü {responseDeadline}. O güne kadar yanıt verilmezse belge kabul edilmiş sayılır.', { responseDeadline: dmy(doc.responseDeadline) }),
      answerLines:
        doc.kind === 'eirsaliye'
          ? content.lines.map((l, i) => ({ no: l.no, name: l.name, qty: l.qty, rejected: posted ? str(ctx.body[`rejected_${i}`]) : '' }))
          : [],
      reason: str(ctx.body.reason),
      conversion: conversion && {
        ...conversion,
        accept: canAccept,
        action: canAccept
          ? conversion.target === 'bill'
            ? __('Kabul et ve alış faturası oluştur')
            : __('Kabul et ve mal kabul oluştur')
          : conversion.target === 'bill'
            ? __('Alış faturası oluştur')
            : __('Mal kabul oluştur'),
        plainAction: __('Yanıtlamadan kayda al'),
        duplicate: same ? __('{number} numarasıyla girilmiş bir alış faturanız var. İkinci kez borç yazılmaması için o fatura seçildi; belge ona bağlanır.', { number: doc.documentNo }) : '',
        targetId: posted ? str(ctx.body.targetId) : (same?.id ?? ''),
        candidates: conversion.candidates.map((c) => ({ value: c.id, label: c.label })),
        hasProducts: conversion.products.length > 0,
        products: conversion.products.map((p) => ({ value: p.id, label: p.name, sublabel: p.code })),
        lines: content.lines.map((l, i) => ({
          no: l.no,
          code: l.code,
          name: l.name,
          qty: l.qty,
          variantId: `variant_${i}` in ctx.body ? str(ctx.body[`variant_${i}`]) : (conversion.lines.find((x) => x.lineNo === l.no)?.variantId ?? ''),
        })),
      },
      canIgnore: mayConvert && doc.status === 'new',
      canRestore: mayConvert && doc.status === 'ignored',
      content,
      targetLabel: doc.target?.type === 'receipt' ? __('Mal kabul {number}', { number: doc.target.number }) : __('Alış faturası'),
      links: {
        index: ctx.url(`inbox-${doc.kind}.index`),
        // Fatura finansın, mal kabul stokun ekranındadır; yolu modülün dışa açık adresidir.
        target: doc.target ? (doc.target.type === 'bill' ? `/finance/bills/${doc.target.id}` : `/stock/transfers/${doc.target.id}`) : '',
        preview: url('preview'),
        pdf: url('pdf'),
        xml: url('xml'),
        respond: url('respond'),
        convert: url('convert'),
        ignore: url('ignore'),
      },
    },
    status
  )
}
const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetInboxDocument, { id: ctx.params.id! })
const SAVED: Record<string, string> = translated({
  respond: 'Yanıt kaydedildi; gönderene iletiliyor.',
  linked: 'Belge seçilen kayda bağlandı.',
  ignored: 'Belge yok sayıldı.',
  restored: 'Belge yeniden işlem bekliyor.',
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const saved = SAVED[str(ctx.query.saved)]
  return page(ctx, await load(ctx), saved ? { saved } : {})
}
export async function preview(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  return respond.view('edocument::preview', {
    content: contentView(doc.content),
    links: { back: ctx.url(`inbox-${doc.kind}.show`, { id: doc.id }), pdf: ctx.url(`inbox-${doc.kind}.pdf`, { id: doc.id }) },
  })
}
export async function pdf(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { fileName, data } = await ctx.queries.ask(GetInboxPdf, { id: ctx.params.id! })
  return { kind: 'download', filename: fileName, contentType: 'application/pdf', body: data }
}
export async function xml(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { fileName, xml } = await ctx.queries.ask(GetInboxXml, { id: ctx.params.id! })
  return { kind: 'download', filename: fileName, contentType: 'application/xml; charset=utf-8', body: xml }
}

async function act(ctx: HttpRequestContext, run: (ref: { id: string; version: number }) => Promise<string | HttpResponse>): Promise<HttpResponse> {
  try {
    const done = await run({ id: ctx.params.id!, version: Number(ctx.body.version) })
    if (typeof done !== 'string') return done
    const { kind, id } = await load(ctx)
    return respond.redirect(`${ctx.url(`inbox-${kind}.show`, { id })}?saved=${done}`)
  } catch (error) {
    return page(ctx, await load(ctx), { failure: failureOf(error) }, 422)
  }
}
export const answer = (ctx: HttpRequestContext) =>
  act(ctx, async (ref) => {
    await ctx.commands.dispatch(RespondInbox, {
      ...ref,
      accept: ctx.body.accept === 'true',
      reason: str(ctx.body.reason).trim(),
      lines: formLines(ctx).map(({ lineNo, index }) => ({ lineNo, rejected: str(ctx.body[`rejected_${index}`]).trim() || '0' })),
    })
    return 'respond'
  })
export const convert = (ctx: HttpRequestContext) =>
  act(ctx, async (ref) => {
    const targetId = str(ctx.body.targetId)
    const lines = formLines(ctx).map(({ lineNo, index }) => {
      const variantId = str(ctx.body[`variant_${index}`])
      return { lineNo, ...(variantId ? { variantId } : {}) }
    })
    const { document, warnings } = await ctx.commands.dispatch(ConvertInbox, { ...ref, ...(ctx.body.accept === 'true' ? { accept: true } : {}), ...(targetId ? { targetId } : {}), ...(lines.length ? { lines } : {}) })
    if (targetId) return 'linked'
    // Uyarılar yalnızca dönüştürme anında bilinir; sayfa yönlendirilmeden gösterilir.
    const saved = document.target!.type === 'bill' ? __('Taslak alış faturası açıldı; denetleyip kesinleştirin.') : __('Mal kabul {number} açıldı.', { number: document.target!.number })
    return page(ctx, document, { saved, warnings })
  })
export const ignore = (ctx: HttpRequestContext) =>
  act(ctx, async (ref) => {
    const ignored = ctx.body.ignored === 'true'
    await ctx.commands.dispatch(IgnoreInbox, { ...ref, ignored })
    return ignored ? 'ignored' : 'restored'
  })
