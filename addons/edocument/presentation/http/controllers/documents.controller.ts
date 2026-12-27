/** e-Belge · Giden: e-Fatura ve e-Arşiv listeleri, belge kaydı ve işlemleri. */
import { AuthorizationError, NotFoundError, __, translated } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ConfirmPortalCancellation,
  GetEDocument,
  GetEDocumentContent,
  GetEDocumentPdf,
  GetEDocumentXml,
  IssueDespatch,
  ResendDocument,
  ResendPendingDocuments,
  SendDocument,
  PageEDocuments,
  type DocumentActionDto,
  type DocumentKindDto,
  type EDocumentDetailDto,
  type DocumentStatusDto,
} from '../../../contracts/index.ts'
import { contentView } from '../../../application/content-view.ts'
import { dateTime, dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { DELIVERY, DOCUMENT_STATUS, INVOICE_TYPE, KIND, PROFILE } from '../labels.ts'

const TITLES: Record<DocumentKindDto, string> = translated({ efatura: 'e-Faturalar', earsiv: 'e-Arşiv faturalar', eirsaliye: 'e-İrsaliyeler' })
const EMPTY: Record<DocumentKindDto, string> = translated({
  efatura: 'Alıcısı e-Fatura kullanıcısı olan satış faturaları kesinleşince burada görünür.',
  earsiv: 'Alıcısı e-Fatura kullanıcısı olmayan satış faturaları kesinleşince burada görünür.',
  eirsaliye: 'e-İrsaliye kullanımı açıkken doğrulanan sevkler ve tedarikçiye iadeler burada görünür.',
})
const failureOf = (error: unknown): FormFailure =>
  error instanceof AuthorizationError ? { message: error.message, fields: {} } : formFailure(error)

const VIEWS: ReadonlyArray<{ key: string; label: string; statuses: readonly DocumentStatusDto[] }> = translated([
  { key: '', label: 'Tümü', statuses: [] },
  { key: 'queued', label: 'Kuyrukta', statuses: ['queued', 'sending'] },
  { key: 'problem', label: 'Hatalı', statuses: ['error', 'failed'] },
  { key: 'sent', label: 'Gönderilen', statuses: ['sent', 'delivered', 'accepted'] },
  { key: 'rejected', label: 'Reddedilen', statuses: ['rejected'] },
  { key: 'cancelled', label: 'İptal', statuses: ['cancel_requested', 'cancelled'] },
])

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'no', label: 'Belge no' },
  { value: 'receiver', label: 'Alıcı' },
  { value: 'vkn', label: 'VKN / TCKN' },
])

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
  const base = ctx.url(`${kind}.index`)
  return respond.view(
    'edocument::documents/index',
    {
      title: TITLES[kind],
      empty: EMPTY[kind],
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
        source: d.sourceNo,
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
  return ctx.query.queued !== undefined && Number.isInteger(n) ? { saved: __('{value} belge yeniden kuyruğa alındı.', { value: n }) } : {}
}
export const efatura = (ctx: HttpRequestContext) => listPage(ctx, 'efatura', requeued(ctx))
export const earsiv = (ctx: HttpRequestContext) => listPage(ctx, 'earsiv', requeued(ctx))
export const eirsaliye = (ctx: HttpRequestContext) => listPage(ctx, 'eirsaliye', requeued(ctx))

export async function resendPending(ctx: HttpRequestContext): Promise<HttpResponse> {
  const kind = (['earsiv', 'eirsaliye'] as const).find((k) => k === ctx.body.kind) ?? 'efatura'
  try {
    const { queued } = await ctx.commands.dispatch(ResendPendingDocuments, {})
    return respond.redirect(`${ctx.url(`${kind}.index`)}?queued=${queued}`)
  } catch (error) {
    return listPage(ctx, kind, { failure: failureOf(error) }, 422)
  }
}

const SAVED: Record<string, string> = translated({
  send: 'Belge gönderim kuyruğuna alındı.',
  resend: 'İşlem yeniden kuyruğa alındı.',
  portal: 'Portal iptali kaydedildi. Artık faturayı finansta iptal edebilirsiniz.',
})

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
  const despatch = doc.kind === 'eirsaliye'
  // XML yalnızca belge hazırlanınca vardır; içerik okunamazsa sayfa yine açılır.
  const content = await ctx.queries.ask(GetEDocumentContent, { id: doc.id }).catch((error: unknown) => {
    if (error instanceof NotFoundError) return null
    throw error
  })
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
        { label: __('Belge türü'), value: KIND[doc.kind] },
        { label: __('Senaryo'), value: PROFILE[doc.profile] },
        { label: despatch ? __('İrsaliye tipi') : __('Fatura tipi'), value: INVOICE_TYPE[doc.invoiceType] },
        { label: __('ETTN'), value: doc.uuid },
        ...(despatch ? [{ label: __('Sevk'), value: doc.sourceNo }] : []),
        ...(doc.kind === 'earsiv' ? [{ label: __('Teslim şekli'), value: DELIVERY[doc.deliveryMethod] }] : []),
      ],
      receiver: [
        { label: __('Alıcı'), value: doc.receiverName },
        { label: __('VKN / TCKN'), value: doc.receiverVkn },
        ...(doc.receiverAlias ? [{ label: __('Posta kutusu'), value: doc.receiverAlias }] : []),
        { label: __('Gönderim'), value: dateTime(doc.sentAt) || '—' },
        ...(doc.respondedAt ? [{ label: __('Yanıt'), value: `${dateTime(doc.respondedAt)} · ${doc.responseReason}` }] : []),
      ],
      date: dmy(doc.issueDate),
      total: despatch ? '' : `${trMoney(doc.total)} ${doc.currencyCode}`,
      sourceLabel: despatch ? __('Sevk') : __('Fatura'),
      fixHint: despatch
        ? __('Eksik araç, sürücü ya da taşıyıcı bilgisini sevk ekranındaki Taşıma bölümünde, adresi cari kartında tamamlayıp belgeyi yeniden gönderin. Numara ve ETTN değişmez.')
        : __('Eksik ya da yanlış bilgiyi cari kartında veya şirket kartında düzeltip belgeyi yeniden gönderin. Numara ve ETTN değişmez.'),
      content: content && contentView(content),
      history: doc.history.map((h) => ({
        title: DOCUMENT_STATUS[h.status]!.text,
        text: h.code ? `${h.message} (${h.code})` : h.message,
        time: dateTime(h.at),
      })),
      canSend: canSend && allows('send'),
      canResend: canResend && (allows('resend') || allows('retry-cancel')),
      resendText: allows('retry-cancel') ? __('İptali yeniden ilet') : __('Yeniden gönder'),
      canPortal: canCancel && allows('confirm-portal'),
      reason: str(ctx.body.reason),
      links: {
        index: ctx.url(`${doc.kind}.index`),
        // Fatura finansın, sevk stokun, perakende fişi mağaza kasasının ekranındadır; yolu modülün dışa açık adresidir.
        source: despatch ? `/stock/transfers/${doc.source.id}` : doc.source.module === 'pos' ? `/pos/receipts/${doc.source.id}` : `/finance/${doc.sourceKind === 'purchase_return' ? 'bills' : 'invoices'}/${doc.source.id}`,
        xml: content ? ctx.url(`${doc.kind}.xml`, { id: doc.id }) : '',
        pdf: content ? ctx.url(`${doc.kind}.pdf`, { id: doc.id }) : '',
        preview: content ? ctx.url(`${doc.kind}.preview`, { id: doc.id }) : '',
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
    else throw new NotFoundError(__('İşlem bulunamadı.'))
    const { kind, status } = await load(ctx)
    // Veri hâlâ eksikse yeniden gönderilen belge hatalı kalır; gerekçesi sayfada görünür.
    const saved = action === 'resend' && status === 'error' ? '' : `?saved=${action}`
    return respond.redirect(`${ctx.url(`${kind}.show`, { id })}${saved}`)
  } catch (error) {
    return page(ctx, await load(ctx), { failure: failureOf(error) }, 422)
  }
}

export async function pdf(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { fileName, data } = await ctx.queries.ask(GetEDocumentPdf, { id: ctx.params.id! })
  return { kind: 'download', filename: fileName, contentType: 'application/pdf', body: data }
}
export async function xml(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { fileName, xml } = await ctx.queries.ask(GetEDocumentXml, { id: ctx.params.id! })
  return { kind: 'download', filename: fileName, contentType: 'application/xml; charset=utf-8', body: xml }
}

export async function preview(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { kind, id } = await load(ctx)
  return respond.view('edocument::preview', {
    content: contentView(await ctx.queries.ask(GetEDocumentContent, { id })),
    links: { back: ctx.url(`${kind}.show`, { id }), pdf: ctx.url(`${kind}.pdf`, { id }) },
  })
}

/** Transfer ekranındaki panelden: e-İrsaliyesi olmayan tamamlanmış sevk */
const despatchForm = (ctx: HttpRequestContext, transferId: string, failure?: FormFailure) =>
  respond.view(
    'edocument::documents/new_despatch',
    {
      transferId,
      ...(failure ? { failure } : {}),
      links: { action: ctx.url('eirsaliye.store'), index: ctx.url('eirsaliye.index'), back: transferId ? `/stock/transfers/${transferId}` : ctx.url('eirsaliye.index') },
    },
    failure ? 422 : undefined
  )
/** Kimlik adres satırından gelir; bağlantıya yalnızca kimlik biçimindeyse yazılır */
const transferOf = (value: unknown) => (/^[\w-]{1,64}$/.test(str(value)) ? str(value) : '')
export const newDespatch = async (ctx: HttpRequestContext) => despatchForm(ctx, transferOf(ctx.query.transfer))
export async function storeDespatch(ctx: HttpRequestContext): Promise<HttpResponse> {
  const transferId = transferOf(ctx.body.transferId)
  try {
    const d = await ctx.commands.dispatch(IssueDespatch, { transferId })
    return respond.redirect(ctx.url('eirsaliye.show', { id: d.id }))
  } catch (error) {
    return despatchForm(ctx, transferId, failureOf(error))
  }
}
