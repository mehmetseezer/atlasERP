/** e-Belge · Giden: e-Fatura ve e-Arşiv listeleri, belge kaydı ve işlemleri. */
import { AuthorizationError, NotFoundError, __, translateStored, translated } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ConfirmPortalCancellation,
  EmailDocument,
  GetDocumentEmail,
  GetEDocument,
  GetEDocumentContent,
  GetEDocumentPdf,
  GetEDocumentXml,
  IssueDespatch,
  ResendDocument,
  ResendPendingDocuments,
  SendDocument,
  SettleRejection,
  PageEDocuments,
  type DocumentActionDto,
  type DocumentKindDto,
  type FixAreaDto,
  type EDocumentDetailDto,
  type DocumentStatusDto,
} from '../../../contracts/index.ts'
import { contentView } from '../../../application/content-view.ts'
import { dateTime, dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { DELIVERY, DOCUMENT_STATUS, INVOICE_TYPE, KIND, PROFILE } from '../labels.ts'
import { nextWork } from '../work.ts'

const TITLES: Record<DocumentKindDto, string> = translated({ efatura: 'e-Faturalar', earsiv: 'e-Arşiv faturalar', eirsaliye: 'e-İrsaliyeler' })
const EMPTY: Record<DocumentKindDto, string> = translated({
  efatura: 'Alıcısı e-Fatura kullanıcısı olan satış faturaları kesinleşince burada görünür.',
  earsiv: 'Alıcısı e-Fatura kullanıcısı olmayan satış faturaları kesinleşince burada görünür.',
  eirsaliye: 'e-İrsaliye kullanımı açıkken doğrulanan sevkler ve tedarikçiye iadeler burada görünür.',
})
const failureOf = (error: unknown): FormFailure =>
  error instanceof AuthorizationError ? { message: error.message, fields: {} } : formFailure(error)

const VIEWS: ReadonlyArray<{ key: string; label: string; statuses: readonly DocumentStatusDto[]; undecided?: boolean }> = translated([
  { key: '', label: 'Tümü', statuses: [] },
  { key: 'queued', label: 'Kuyrukta', statuses: ['queued', 'sending'] },
  { key: 'problem', label: 'Hatalı', statuses: ['error', 'failed'] },
  { key: 'sent', label: 'Gönderilen', statuses: ['sent', 'delivered', 'accepted'] },
  { key: 'undecided', label: 'Karar bekleyen', statuses: ['rejected'], undecided: true },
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
    ctx.queries.ask(PageEDocuments, { kind, statuses: view.statuses, ...(view.undecided ? { undecided: true } : {}), grid }),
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
        detail: translateStored(d.statusDetail),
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
  settle: 'Karar kaydedildi; belge yapılacaklardan çıktı.',
  email: 'E-posta gönderim kuyruğuna alındı. Durumunu Yazışma sekmesinde görebilirsiniz.',
  portal: 'Portal iptali kaydedildi. Artık faturayı finansta iptal edebilirsiniz.',
})

type StepState = 'done' | 'current' | 'todo'
/** Kesilen belgenin yolu; iptal edilende yol gösterilmez */
function stepsOf(doc: EDocumentDetailDto): Array<{ label: string; hint?: string; state: StepState }> {
  if (doc.status === 'cancelled' || doc.status === 'cancel_requested') return []
  // Alıcı yalnızca ticari faturaya ve irsaliyeye yanıt verir.
  const answered = doc.profile === 'TICARIFATURA' || doc.profile === 'TEMELIRSALIYE'
  const labels = [__('Hazırlık'), __('Gönderim'), __('Alıcıya ulaşma'), ...(answered ? [doc.status === 'rejected' ? __('Ret yanıtı') : __('Alıcı yanıtı')] : [])]
  // Kaçıncı adımda beklendiği; tamamlanan belgede adım sayısı
  const at = doc.status === 'error' ? 0 : ['queued', 'sending', 'failed'].includes(doc.status) ? 1 : doc.status === 'sent' ? 2 : doc.status === 'delivered' ? 3 : 4
  return labels.map((label, i) => ({ label, state: i < at ? 'done' : i === at ? 'current' : 'todo' }))
}

/** Eksiğin düzeltileceği ekran */
function fixPlace(doc: EDocumentDetailDto, area: FixAreaDto, source: string, settings: string): Array<{ label: string; href: string }> {
  if (area === 'receiver') return [{ label: __('Cari kartını aç'), href: `/contacts/partners/${doc.partnerId}` }]
  if (area === 'source') return [{ label: doc.kind === 'eirsaliye' ? __('Sevki aç') : __('Kaynak belgeyi aç'), href: source }]
  return [{ label: __('Şirket kartını aç'), href: `/base/companies/${doc.companyId}` }, ...(settings ? [{ label: __('Gönderici ili ve ilçesi'), href: settings }] : [])]
}

interface MailForm {
  readonly values: { readonly recipient: string; readonly subject: string; readonly body: string }
  readonly failure: FormFailure
}

async function page(
  ctx: HttpRequestContext,
  doc: EDocumentDetailDto,
  extra: { saved?: string; failure?: FormFailure; mail?: MailForm },
  status?: number
): Promise<HttpResponse> {
  const [canSend, canResend, canCancel, canMail, canSetup] = await Promise.all([
    ctx.can('edocument.document.send'),
    ctx.can('edocument.document.resend'),
    ctx.can('edocument.document.cancel'),
    ctx.can('edocument.document.write-message'),
    ctx.can('edocument.settings.manage'),
  ])
  const despatch = doc.kind === 'eirsaliye'
  // XML yalnızca belge hazırlanınca vardır; içerik okunamazsa sayfa yine açılır.
  const content = await ctx.queries.ask(GetEDocumentContent, { id: doc.id }).catch((error: unknown) => {
    if (error instanceof NotFoundError) return null
    throw error
  })
  const act = (action: string) => ctx.url(`${doc.kind}.act`, { id: doc.id, action })
  const allows = (action: DocumentActionDto) => doc.actions.includes(action)
  // Fatura finansın, sevk stokun, perakende fişi mağaza kasasının ekranındadır; yolu modülün dışa açık adresidir.
  const source = despatch
    ? `/stock/transfers/${doc.source.id}`
    : doc.source.module === 'pos'
      ? `/pos/receipts/${doc.source.id}`
      : `/finance/${doc.sourceKind === 'purchase_return' ? 'bills' : 'invoices'}/${doc.source.id}`
  const undecided = allows('settle')
  const idle = !doc.actions.some((a) => a !== 'confirm-portal') && !doc.fixes.length
  const [email, next] = await Promise.all([canMail ? ctx.queries.ask(GetDocumentEmail, { id: doc.id }) : null, idle ? nextWork(ctx, doc.id) : null])
  const { mail, ...messages } = extra
  return respond.view(
    'edocument::documents/show',
    {
      doc,
      ...messages,
      steps: stepsOf(doc),
      next,
      email: email && { ...email, ...mail?.values, failure: mail?.failure },
      badge: DOCUMENT_STATUS[doc.status],
      kindLabel: KIND[doc.kind],
      problem: ['error', 'failed', 'queued', 'cancel_requested'].includes(doc.status) ? translateStored(doc.statusDetail) : '',
      fixes: doc.fixes.map((f) => ({ text: f.text, places: fixPlace(doc, f.area, source, canSetup ? ctx.url('settings.show') : '') })),
      undecided,
      canSettle: undecided && canCancel,
      note: str(ctx.body.note),
      resolved: doc.resolvedAt ? { at: dateTime(doc.resolvedAt), note: doc.resolutionNote } : null,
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
        ...(doc.emailedAt ? [{ label: __('E-posta'), value: dateTime(doc.emailedAt) }] : []),
        ...(doc.respondedAt ? [{ label: __('Yanıt'), value: `${dateTime(doc.respondedAt)} · ${doc.responseReason}` }] : []),
      ],
      date: dmy(doc.issueDate),
      total: despatch ? '' : `${trMoney(doc.total)} ${doc.currencyCode}`,
      sourceLabel: despatch ? __('Sevk') : __('Fatura'),
      content: content && contentView(content),
      history: doc.history.map((h) => ({
        title: DOCUMENT_STATUS[h.status]!.text,
        text: h.code ? `${translateStored(h.message)} (${h.code})` : translateStored(h.message),
        time: dateTime(h.at),
      })),
      canSend: canSend && allows('send'),
      canResend: canResend && (allows('resend') || allows('retry-cancel')),
      resendText: allows('retry-cancel') ? __('İptali yeniden ilet') : __('Yeniden gönder'),
      canPortal: canCancel && allows('confirm-portal'),
      reason: str(ctx.body.reason),
      links: {
        index: ctx.url(`${doc.kind}.index`),
        source,
        xml: content ? ctx.url(`${doc.kind}.xml`, { id: doc.id }) : '',
        pdf: content ? ctx.url(`${doc.kind}.pdf`, { id: doc.id }) : '',
        preview: content ? ctx.url(`${doc.kind}.preview`, { id: doc.id }) : '',
        send: act('send'),
        resend: act('resend'),
        portal: act('portal'),
        settle: act('settle'),
        email: act('email'),
        partner: `/contacts/partners/${doc.partnerId}`,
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
  if (action === 'email') {
    const values = { recipient: str(ctx.body.recipient), subject: str(ctx.body.subject), body: str(ctx.body.body) }
    try {
      const { kind } = await ctx.commands.dispatch(EmailDocument, { ...ref, ...values })
      return respond.redirect(`${ctx.url(`${kind}.show`, { id })}?saved=email`)
    } catch (error) {
      return page(ctx, await load(ctx), { mail: { values, failure: failureOf(error) } }, 422)
    }
  }
  try {
    if (action === 'send') await ctx.commands.dispatch(SendDocument, ref)
    else if (action === 'resend') await ctx.commands.dispatch(ResendDocument, ref)
    else if (action === 'portal') await ctx.commands.dispatch(ConfirmPortalCancellation, { ...ref, reason: str(ctx.body.reason) })
    else if (action === 'settle') await ctx.commands.dispatch(SettleRejection, { ...ref, note: str(ctx.body.note) })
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
