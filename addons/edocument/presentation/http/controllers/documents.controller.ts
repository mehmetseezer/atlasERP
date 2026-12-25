/** e-Belge · Giden: e-Fatura ve e-Arşiv listeleri, belge kaydı ve işlemleri. */
import { AuthorizationError, NotFoundError } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ConfirmPortalCancellation,
  GetEDocument,
  GetEDocumentXml,
  ResendDocument,
  ResendPendingDocuments,
  SendDocument,
  PageEDocuments,
  type DocumentActionDto,
  type DocumentKindDto,
  type EDocumentDetailDto,
  type DocumentStatusDto,
} from '../../../contracts/index.ts'
import { dateTime, dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { DELIVERY, DOCUMENT_STATUS, INVOICE_TYPE, KIND, PROFILE } from '../labels.ts'

const failureOf = (error: unknown): FormFailure =>
  error instanceof AuthorizationError ? { message: error.message, fields: {} } : formFailure(error)

const VIEWS: ReadonlyArray<{ key: string; label: string; statuses: readonly DocumentStatusDto[] }> = [
  { key: '', label: 'Tümü', statuses: [] },
  { key: 'queued', label: 'Kuyrukta', statuses: ['queued', 'sending'] },
  { key: 'problem', label: 'Hatalı', statuses: ['error', 'failed'] },
  { key: 'sent', label: 'Gönderilen', statuses: ['sent', 'delivered', 'accepted'] },
  { key: 'rejected', label: 'Reddedilen', statuses: ['rejected'] },
  { key: 'cancelled', label: 'İptal', statuses: ['cancel_requested', 'cancelled'] },
]

/** Hızlı süzgecin alanları */
const FIELDS = [
  { value: 'no', label: 'Belge no' },
  { value: 'receiver', label: 'Alıcı' },
  { value: 'vkn', label: 'VKN / TCKN' },
]

async function listPage(
  ctx: HttpRequestContext,
  kind: DocumentKindDto,
  extra: { saved?: string; failure?: FormFailure } = {},
  status?: number
): Promise<HttpResponse> {
  const view = VIEWS.find((v) => v.key === str(ctx.query.view)) ?? VIEWS[0]!
  const grid = pageRequest(ctx.query, FIELDS)
  const [page, canResend] = await Promise.all([
    ctx.queries.ask(PageEDocuments, { kind, statuses: view.statuses, grid }),
    ctx.can('edocument.document.resend'),
  ])
  const base = ctx.url(kind === 'efatura' ? 'efatura.index' : 'earsiv.index')
  const title = kind === 'efatura' ? 'e-Faturalar' : 'e-Arşiv faturalar'
  return respond.view(
    'edocument::documents/index',
    {
      title,
      kind,
      ...extra,
      active: view.label,
      views: VIEWS.map((v) => ({ label: v.label, href: v.key ? `${base}?view=${v.key}` : base, active: v === view })),
      canResend: canResend && page.resendable > 0,
      ...pageGrid(grid, page, FIELDS, (d) => ({
        no: d.documentNo,
        date: dmy(d.issueDate),
        receiver: d.receiverName,
        vkn: d.receiverVkn,
        profile: PROFILE[d.profile],
        type: INVOICE_TYPE[d.invoiceType],
        total: `${trMoney(d.total)} ${d.currencyCode}`,
        badge: DOCUMENT_STATUS[d.status],
        detail: d.statusDetail,
        href: ctx.url(`${d.kind}.show`, { id: d.id }),
      })),
      links: { resend: ctx.url('documents.resend-pending') },
    },
    status
  )
}
const requeued = (ctx: HttpRequestContext) => {
  const n = Number(ctx.query.queued)
  return ctx.query.queued !== undefined && Number.isInteger(n) ? { saved: `${n} belge yeniden kuyruğa alındı.` } : {}
}
export const efatura = (ctx: HttpRequestContext) => listPage(ctx, 'efatura', requeued(ctx))
export const earsiv = (ctx: HttpRequestContext) => listPage(ctx, 'earsiv', requeued(ctx))

export async function resendPending(ctx: HttpRequestContext): Promise<HttpResponse> {
  const kind = ctx.body.kind === 'earsiv' ? 'earsiv' : 'efatura'
  try {
    const { queued } = await ctx.commands.dispatch(ResendPendingDocuments, {})
    return respond.redirect(`${ctx.url(`${kind}.index`)}?queued=${queued}`)
  } catch (error) {
    return listPage(ctx, kind, { failure: failureOf(error) }, 422)
  }
}

const SAVED: Record<string, string> = {
  send: 'Belge gönderim kuyruğuna alındı.',
  resend: 'İşlem yeniden kuyruğa alındı.',
  portal: 'Portal iptali kaydedildi. Artık faturayı finansta iptal edebilirsiniz.',
}

async function page(
  ctx: HttpRequestContext,
  doc: EDocumentDetailDto,
  extra: { saved?: string; failure?: FormFailure },
  status?: number
): Promise<HttpResponse> {
  const [canSend, canResend, canCancel] = await Promise.all([
    ctx.can('edocument.document.send'),
    ctx.can('edocument.document.resend'),
    ctx.can('edocument.document.cancel'),
  ])
  const act = (action: string) => ctx.url(`${doc.kind}.act`, { id: doc.id, action })
  const allows = (action: DocumentActionDto) => doc.actions.includes(action)
  return respond.view(
    'edocument::documents/show',
    {
      doc,
      ...extra,
      badge: DOCUMENT_STATUS[doc.status],
      kindLabel: KIND[doc.kind],
      problem: ['error', 'failed', 'queued', 'cancel_requested'].includes(doc.status) ? doc.statusDetail : '',
      info: [
        { label: 'Belge türü', value: KIND[doc.kind] },
        { label: 'Senaryo', value: PROFILE[doc.profile] },
        { label: 'Fatura tipi', value: INVOICE_TYPE[doc.invoiceType] },
        { label: 'ETTN', value: doc.uuid },
        ...(doc.kind === 'earsiv' ? [{ label: 'Teslim şekli', value: DELIVERY[doc.deliveryMethod] }] : []),
      ],
      receiver: [
        { label: 'Alıcı', value: doc.receiverName },
        { label: 'VKN / TCKN', value: doc.receiverVkn },
        ...(doc.receiverAlias ? [{ label: 'Posta kutusu', value: doc.receiverAlias }] : []),
        { label: 'Gönderim', value: dateTime(doc.sentAt) || '—' },
        ...(doc.respondedAt ? [{ label: 'Yanıt', value: `${dateTime(doc.respondedAt)} · ${doc.responseReason}` }] : []),
      ],
      date: dmy(doc.issueDate),
      total: `${trMoney(doc.total)} ${doc.currencyCode}`,
      history: doc.history.map((h) => ({
        title: DOCUMENT_STATUS[h.status]!.text,
        text: h.code ? `${h.message} (${h.code})` : h.message,
        time: dateTime(h.at),
      })),
      canSend: canSend && allows('send'),
      canResend: canResend && (allows('resend') || allows('retry-cancel')),
      resendText: allows('retry-cancel') ? 'İptali yeniden ilet' : 'Yeniden gönder',
      canPortal: canCancel && allows('confirm-portal'),
      reason: str(ctx.body.reason),
      links: {
        index: ctx.url(`${doc.kind}.index`),
        // Fatura finansın, perakende fişi mağaza kasasının ekranındadır; yolu modülün dışa açık adresidir.
        invoice: doc.source.module === 'pos' ? `/pos/receipts/${doc.source.id}` : `/finance/${doc.sourceKind === 'purchase_return' ? 'bills' : 'invoices'}/${doc.source.id}`,
        xml: doc.hasXml ? ctx.url(`${doc.kind}.xml`, { id: doc.id }) : '',
        send: act('send'),
        resend: act('resend'),
        portal: act('portal'),
      },
    },
    status
  )
}
const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetEDocument, { id: ctx.params.id! })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const saved = SAVED[str(ctx.query.saved)]
  return page(ctx, await load(ctx), saved ? { saved } : {})
}

export async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { id, action } = ctx.params as { id: string; action: string }
  const ref = { id, version: Number(ctx.body.version) }
  try {
    if (action === 'send') await ctx.commands.dispatch(SendDocument, ref)
    else if (action === 'resend') await ctx.commands.dispatch(ResendDocument, ref)
    else if (action === 'portal') await ctx.commands.dispatch(ConfirmPortalCancellation, { ...ref, reason: str(ctx.body.reason) })
    else throw new NotFoundError('İşlem bulunamadı.')
    const { kind, status } = await load(ctx)
    // Veri hâlâ eksikse yeniden gönderilen belge hatalı kalır; gerekçesi sayfada görünür.
    const saved = action === 'resend' && status === 'error' ? '' : `?saved=${action}`
    return respond.redirect(`${ctx.url(`${kind}.show`, { id })}${saved}`)
  } catch (error) {
    return page(ctx, await load(ctx), { failure: failureOf(error) }, 422)
  }
}

export async function xml(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { fileName, xml } = await ctx.queries.ask(GetEDocumentXml, { id: ctx.params.id! })
  return { kind: 'download', filename: fileName, contentType: 'application/xml; charset=utf-8', body: xml }
}
