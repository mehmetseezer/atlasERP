/**
 * Giden e-belgenin yaşam döngüsü (Modül Kitapçığı edocument, "Durum makinesi", iş kuralları 4–7 ve 10).
 *
 * Fatura kesinleşirken numara ve ETTN verilir (aynı transaction); XML kesinleşme olayıyla hazırlanır; gönderim ve
 * durum sorgusu arka plan işlerindedir. Bu dosyadaki komutlar ağa çıkmaz.
 */
import { randomUUID } from 'node:crypto'
import { AuthorizationError, ConflictError, DomainError, NotFoundError, __, sourceText } from '@atlas/kernel'
import {
  defineCommand,
  defineQuery,
  ID,
  InputReader,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type NotificationInput,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  ConfirmPortalCancellation,
  EmailDocument,
  GetDocumentEmail,
  SettleRejection,
  DocumentDeliveredV1,
  DocumentFailedV1,
  DocumentRejectedV1,
  DocumentSentV1,
  GetDocumentStatusBySource,
  GetEDocument,
  GetEDocumentContent,
  GetEDocumentPdf,
  GetEDocumentXml,
  GetInvoicePlan,
  ListEDocuments,
  ResendDocument,
  ResendPendingDocuments,
  SendDocument,
  PageEDocuments,
  type DocumentActionDto,
  type DocumentEmailDraftDto,
  type DocumentFixDto,
  type DocumentContentDto,
  type DocumentSourceDto,
  type EDocumentDetailDto,
  type EDocumentDto,
  type EDocumentEventV1Payload,
  type EDocumentFilter,
  type InvoicePlanDto,
  type OutgoingDocument,
  type ProviderStatus,
  type EDocumentPageDto,
  type EDocumentPageFilter,
} from '../contracts/index.ts'
import {
  ANONYMOUS_TCKN,
  ANSWERED_PROFILES,
  FOREIGN_VKN,
  MAX_ATTEMPTS,
  RESENDABLE,
  UNSENT,
  canConfirmPortalCancel,
  canRetryCancel,
  cancelBlocker,
  needsPolling,
  retryDelayMs,
  type Status,
} from '../domain/document.ts'
import { buildDespatchXml } from '../domain/despatch.ts'
import { buildInvoiceXml } from '../domain/ubl.ts'
import { readUbl } from '../domain/ubl-reader.ts'
import {
  CANCEL_DAYS_PARAMETER,
  DOCUMENT_RESOURCE,
  RECORD,
  readId,
  readRef,
  today,
  validator,
  type Ctx,
  type EDocumentDeps,
  type Ref,
} from './deps.ts'
import { despatchContent, despatchRoute } from './despatch-content.ts'
import { CancelDocumentJob, SendDocumentJob } from './job-definitions.ts'
import { documentContent, planDto, planInvoice, type DocumentSource } from './plan.ts'
import type { DocumentRow } from './rows.ts'
import { retailSource } from './retail-source.ts'
import { nextNumber } from './series.ts'
import { activeProvider, type ProviderKey } from './providers.ts'
import { loadSettings } from './settings.ts'
import { contentView, printContent } from './content-view.ts'

const READ = { permission: 'edocument.document.read' } as const
/** Kaynak: finans faturası */
export const INVOICE_SOURCE = { source_module: 'finance', source_type: 'invoice' } as const
/** Yanıt alınamayan gönderim bu süreden sonra yeniden kuyruğa girer. */
const STUCK_MS = 15 * 60_000
const POLL_LIMIT = 200
/** Alıcıya görüntüsü gönderilebilen belge: GİB'e iletilmiş, reddedilmemiş ve iptal edilmemiş */
const EMAILABLE: ReadonlySet<Status> = new Set(['sent', 'delivered', 'accepted'])
const ANSWER_WINDOW_MS = 30 * 86_400_000

// --- Modül içi komutlar -------------------------------------------------------------------------

/** Kesinleşen faturaya numara ve ETTN verir; e-belge gerekmiyorsa boş döner. */
export const AssignDocument = defineCommand<{ invoiceId: string; type: string }, { documentNo: string }>(
  'edocument.assign-document.v1'
)
export const CheckInvoiceCancel = defineQuery<{ invoiceId: string }, { blocker: string }>(
  'edocument.check-invoice-cancel.v1'
)
/** `actorId`: faturayı kesinleştiren; belge hatası ona bildirilir */
export const PrepareDocument = defineCommand<{ invoiceId: string; actorId: string }, void>('edocument.prepare-document.v1')
export const CloseCancelledInvoice = defineCommand<{ invoiceId: string; reason: string }, void>(
  'edocument.close-cancelled-invoice.v1'
)

export interface SendRequest {
  readonly via: ProviderKey
  readonly document: OutgoingDocument
  readonly issueDate: string
  /** Belgede yazan alıcı; e-İrsaliyede iletilen adresten farklı olabilir */
  readonly partyVkn: string
  /** Mükellef bilgisi eskidi: göndermeden önce yeniden sorulur (iş kuralı 1) */
  readonly recheckTaxpayer: boolean
}
export const BeginSend = defineCommand<{ id: string }, SendRequest | null>('edocument.begin-send.v1')
export type SendResult =
  | { readonly outcome: 'sent'; readonly ref: string }
  | { readonly outcome: 'failed'; readonly transient: boolean; readonly code: string; readonly message: string }
export const RecordSend = defineCommand<{ id: string; result: SendResult }, void>('edocument.record-send.v1')
export const RecordStatus = defineCommand<{ id: string; status: ProviderStatus }, void>('edocument.record-status.v1')
export const RecordCancel = defineCommand<{ id: string; error?: { transient: boolean; code: string; message: string } }, void>(
  'edocument.record-cancel.v1'
)
export interface PolledDocument {
  readonly id: string
  readonly ref: string
  readonly via: ProviderKey
}
/** Durumu sorulacak belgeler; yarıda kalmış gönderimleri de yeniden kuyruğa alır. */
export const PlanPolling = defineCommand<Record<string, never>, { documents: PolledDocument[] }>(
  'edocument.plan-polling.v1'
)
export const GetCancelRequest = defineQuery<{ id: string }, { ref: string; via: ProviderKey } | null>('edocument.get-cancel-request.v1')

// --- Yardımcılar --------------------------------------------------------------------------------

type Doc = DocumentRow
type Change = Partial<Doc> & { status: Status }
const viaOf = (d: Doc): ProviderKey => ({ providerCode: d.provider_code, environment: d.provider_environment })

type NewDocument = Pick<
  Doc,
  | 'kind'
  | 'profile'
  | 'invoice_type'
  | 'source_module'
  | 'source_type'
  | 'source_id'
  | 'source_kind'
  | 'partner_id'
  | 'receiver_name'
  | 'receiver_vkn'
  | 'receiver_alias'
  | 'issue_date'
  | 'currency_code'
  | 'total'
  | 'delivery_method'
> &
  Partial<Pick<Doc, 'source_no' | 'created_by'>>
/** Faturadan ve perakende satıştan açılan belgelerin ortak yaşam döngüsü */
export interface DocumentLifecycle {
  bySource(source: DocumentSourceDto): Promise<Doc | undefined>
  open(ctx: HandlerContext, given: NewDocument): Promise<Doc>
  prepare(ctx: HandlerContext, d: Doc): Promise<void>
  close(ctx: HandlerContext, d: Doc, message: string): Promise<void>
  dto(d: Doc): Promise<EDocumentDto>
}

export function documentHandlers(deps: EDocumentDeps) {
  const { documents, contents, log } = deps.t

  const actionsOf = (d: Doc, hasXml: boolean): DocumentActionDto[] => [
    ...(d.status === 'queued' && hasXml ? (['send'] as const) : []),
    ...(RESENDABLE.has(d.status) ? (['resend'] as const) : []),
    ...(canRetryCancel(d.kind, d.status, d.retry_count) ? (['retry-cancel'] as const) : []),
    ...(canConfirmPortalCancel(d.kind, d.status) ? (['confirm-portal'] as const) : []),
    ...(d.status === 'rejected' && !d.resolved_at ? (['settle'] as const) : []),
  ]
  const toDocument = async (d: Doc): Promise<EDocumentDto> => {
    // XML yalnızca kuyruktaki belgenin düğmesini etkiler; liste her satır için sorgu yapmaz.
    const hasXml = d.status === 'queued' && (await contents.count({ id: d.id })) > 0
    return {
      id: d.id,
      kind: d.kind,
      profile: d.profile,
      invoiceType: d.invoice_type,
      source: { module: d.source_module, type: d.source_type, id: d.source_id },
      sourceKind: d.source_kind,
      sourceNo: d.source_no,
      documentNo: d.document_no,
      uuid: d.uuid,
      partnerId: d.partner_id,
      receiverName: d.receiver_name,
      receiverVkn: d.receiver_vkn,
      receiverAlias: d.receiver_alias,
      issueDate: d.issue_date,
      currencyCode: d.currency_code,
      total: d.total,
      status: d.status,
      statusDetail: d.status_detail,
      deliveryMethod: d.delivery_method,
      sentAt: d.sent_at,
      respondedAt: d.responded_at,
      responseReason: d.response_reason,
      retryCount: d.retry_count,
      resolvedAt: d.resolved_at,
      resolutionNote: d.resolution_note,
      emailedAt: d.emailed_at,
      hasXml,
      actions: actionsOf(d, hasXml),
      version: d.version,
      createdAt: d.created_at,
    }
  }
  const toDetail = async (d: Doc): Promise<EDocumentDetailDto> => ({
    ...(await toDocument(d)),
    companyId: d.company_id,
    fixes: d.status === 'error' ? await fixesOf(d) : [],
    history: (await log.find({ document_id: d.id }, { orderBy: [['at', 'desc'], ['id', 'desc']] })).map((l) => ({
      at: l.at,
      status: l.status,
      code: l.code,
      message: l.message,
    })),
  })
  const load = async (id: string): Promise<Doc> => {
    const d = await documents.findOne({ id })
    if (!d) throw new NotFoundError(__('e-Belge bulunamadı.'))
    return d
  }
  const ofInvoice = (invoiceId: string) => documents.findOne({ ...INVOICE_SOURCE, source_id: invoiceId })

  /** Faturanın kaynağı ve hâlâ geçerli olup olmadığı */
  async function invoiceSource(d: Doc): Promise<(DocumentSource & { valid: boolean }) | undefined> {
    if (d.source_module !== INVOICE_SOURCE.source_module) return retailSource(deps, d)
    const invoice = await deps.invoices.get(d.source_id, d.source_kind)
    return invoice && { invoice, valid: invoice.status === 'posted' }
  }
  /** Kaynağın güncel verisinden XML ve alıcı; `fixes` doluysa belge gönderilemez */
  async function render(d: Doc): Promise<{ xml: () => string; customer: { name: string; taxId: string }; fixes: DocumentFixDto[] }> {
    if (d.kind === 'eirsaliye') {
      const transfer = await deps.stock.despatch(d.source_id)
      if (!transfer) throw new NotFoundError(__('Kaynak sevk bulunamadı.'))
      const { data, fixes } = await despatchContent(deps, d, transfer)
      return { xml: () => buildDespatchXml(data), customer: data.customer, fixes }
    }
    const source = await invoiceSource(d)
    if (!source) throw new NotFoundError(__('Kaynak fatura bulunamadı.'))
    const { data, fixes } = await documentContent(deps, d, source)
    // Faturada irsaliye, varsa e-İrsaliye numarasıyla gösterilir; satış modülü transfer numarasını bilir.
    const dispatches = await Promise.all(
      data.dispatches.map(async (x) => {
        const e = await documents.findOne({ source_module: 'stock', source_no: x.no })
        return e && e.status !== 'cancelled' ? { no: e.document_no, date: e.issue_date } : x
      })
    )
    return { xml: () => buildInvoiceXml({ ...data, dispatches }), customer: data.customer, fixes }
  }
  /** Kaynağı silinmiş ya da kullanıcının göremediği belgenin eksiği söylenemez; kayıtlı hata iletisi yine görünür. */
  async function fixesOf(d: Doc): Promise<DocumentFixDto[]> {
    try {
      return (await render(d)).fixes
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof AuthorizationError) return []
      throw error
    }
  }

  const writeLog = (ctx: HandlerContext, d: Doc, status: Status, message: string, code = '') =>
    log.insert({
      id: ctx.newId(),
      company_id: d.company_id,
      document_id: d.id,
      at: ctx.now().toISOString(),
      status,
      code,
      message,
    })

  /** Durumu ve geçmişi birlikte yazar. */
  async function change(ctx: HandlerContext, d: Doc, patch: Change, message: string, code = ''): Promise<Doc> {
    await documents.updateVersioned({ id: d.id }, d.version, { ...patch, updated_at: ctx.now().toISOString() })
    await writeLog(ctx, d, patch.status, message, code)
    ctx.audit.resource(DOCUMENT_RESOURCE, d.id, { status: { before: d.status, after: patch.status } })
    return load(d.id)
  }
  const eventOf = (d: Doc): EDocumentEventV1Payload => ({
    documentId: d.id,
    kind: d.kind,
    documentNo: d.document_no,
    uuid: d.uuid,
    source: { module: d.source_module, type: d.source_type, id: d.source_id },
  })
  const notify = (ctx: HandlerContext, d: Doc, n: Pick<NotificationInput, 'kind' | 'title' | 'body'>) =>
    d.created_by
      ? ctx.notifications.notify([d.created_by], {
          ...n,
          body: (n.body ?? '').slice(0, 2000),
          link: `/edocument/${d.kind}/${d.id}`,
          resource: { type: DOCUMENT_RESOURCE, id: d.id },
          // Belgeyi işi kuyruğa alan kişi de sonucu saatler sonra öğrenir.
          includeActor: true,
        })
      : Promise.resolve(0)

  /** Kullanıcı düzeltmesi bekleyen durum: `error` belge ya da veri hatası, `failed` ulaşılamayan entegratör. */
  async function fail(ctx: HandlerContext, d: Doc, status: 'error' | 'failed', message: string, code = '', patch: Partial<Doc> = {}) {
    const after = await change(ctx, d, { ...patch, status, status_detail: message }, message, code)
    ctx.publish(DocumentFailedV1, { ...eventOf(after), reason: message })
    await notify(ctx, after, { kind: 'edocument.document-failed', title: sourceText('{document_no} gönderilemedi', { document_no: d.document_no }), body: message })
  }

  /** XML'i güncel verilerle üretir. Veri eksikse belge `error` olur ve false döner. */
  async function build(ctx: HandlerContext, d: Doc): Promise<boolean> {
    const { xml, customer, fixes } = await render(d)
    if (fixes.length) {
      await fail(ctx, d, 'error', fixes.map((f) => f.text).join(' '))
      return false
    }
    const row = { xml: xml(), updated_at: ctx.now().toISOString() }
    if (!(await contents.update({ id: d.id }, row)))
      await contents.insert({ id: d.id, company_id: d.company_id, ...row })
    await documents.update({ id: d.id }, { receiver_name: customer.name, receiver_vkn: customer.taxId })
    return true
  }
  /**
   * `uniqueKey` verilmez: çalışan iş kendi anahtarını tuttuğu için sonraki denemeyi yutardı. Çift gönderimi
   * BeginSend önler; belgeyi yalnızca `queued` iken alır.
   */
  const enqueue = (ctx: Ctx, id: string, delayMs = 0) => ctx.jobs.enqueue(SendDocumentJob, { documentId: id }, { delayMs })
  const enqueueCancel = (ctx: Ctx, id: string, delayMs = 0) =>
    ctx.jobs.enqueue(CancelDocumentJob, { documentId: id }, { delayMs })

  /** Belgeyi numarası ve ETTN'siyle açar; çağıranın transaction'ında çalışır. */
  async function open(ctx: HandlerContext, given: NewDocument): Promise<Doc> {
    const now = ctx.now()
    const at = now.toISOString()
    const d: Doc = {
      id: ctx.newId(),
      company_id: ctx.companyId!,
      ...given,
      source_no: given.source_no ?? '',
      document_no: await nextNumber(deps, ctx, given.kind, Number(given.issue_date.slice(0, 4))),
      uuid: randomUUID(),
      issue_time: new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', timeStyle: 'medium' }).format(now),
      status: 'queued',
      status_detail: '',
      provider_code: '',
      provider_environment: 'test',
      provider_ref: '',
      sent_at: '',
      responded_at: '',
      response: '',
      response_reason: '',
      retry_count: 0,
      resolved_at: '',
      resolution_note: '',
      emailed_at: '',
      created_by: given.created_by ?? ctx.principal?.userId ?? ctx.principal?.onBehalfOf ?? null,
      version: 1,
      created_at: at,
      updated_at: at,
    }
    await documents.insert(d)
    await writeLog(ctx, d, 'queued', sourceText('Belge oluşturuldu.'))
    ctx.audit.resource(DOCUMENT_RESOURCE, d.id, { documentNo: { after: d.document_no }, status: { after: d.status } })
    return d
  }
  /** XML'i hazırlar; otomatik gönderim açıksa belgeyi kuyruğa alır. */
  async function prepareToSend(ctx: HandlerContext, d: Doc): Promise<void> {
    if ((await build(ctx, d)) && (await loadSettings(deps)).autoSend) await enqueue(ctx, d.id)
  }
  /** Kaynağı iptal edilen belge: gönderilmemişse kapanır, gönderilmiş e-Arşiv'in iptali entegratöre iletilir. */
  async function close(ctx: HandlerContext, d: Doc, message: string): Promise<void> {
    if (d.status === 'cancelled') return
    if (UNSENT.has(d.status) || d.kind !== 'earsiv') {
      // Gönderilmiş e-Fatura buraya ancak alıcı reddettikten ya da portalda iptal edildiği bildirildikten sonra gelir.
      await change(ctx, d, { status: 'cancelled', status_detail: '' }, message)
      return
    }
    await change(ctx, d, { status: 'cancel_requested', status_detail: '', retry_count: 0 }, message)
    await enqueueCancel(ctx, d.id)
  }
  const lifecycle: DocumentLifecycle = {
    bySource: (s) => documents.findOne({ source_module: s.module, source_type: s.type, source_id: s.id }),
    open,
    prepare: prepareToSend,
    close,
    dto: toDocument,
  }

  // --- Kesinleştirme ----------------------------------------------------------------------------

  const assign: CommandHandlerRegistration<{ invoiceId: string; type: string }, { documentNo: string }> = {
    command: AssignDocument,
    // Fatura kesinleştirme yetkisi finansta denetlenir; bu komut yalnızca o transaction içinde çağrılır.
    access: { public: true },
    validate: validator((r) => ({
      invoiceId: r.text('invoiceId', { required: true, pattern: ID }) ?? '',
      type: r.text('type', { required: true }) ?? '',
    })),
    async handle({ invoiceId, type }, ctx) {
      const inv = await deps.invoices.get(invoiceId, type)
      if (!inv) throw new NotFoundError(__('Fatura bulunamadı.'))
      if ((inv.status !== 'draft' && inv.status !== 'pending_approval') || (await ofInvoice(invoiceId)))
        throw new ConflictError(__('Bu faturaya e-belge numarası verilemez.'))
      const plan = await planInvoice(deps, ctx, inv)
      if (plan.outcome === 'blocked') throw new DomainError(__('e-Belge oluşturulamaz. {issues}', { issues: plan.issues.join(' ') }))
      if (plan.outcome !== 'document') return { documentNo: '' }
      const d = await open(ctx, {
        kind: plan.kind,
        profile: plan.profile,
        invoice_type: plan.invoiceType,
        ...INVOICE_SOURCE,
        source_id: inv.id,
        source_kind: inv.type,
        partner_id: inv.partnerId,
        receiver_name: plan.receiver.name,
        receiver_vkn: plan.receiver.taxId,
        receiver_alias: plan.receiverAlias,
        issue_date: inv.invoiceDate,
        currency_code: inv.currencyCode,
        total: inv.totals.payable,
        delivery_method: plan.deliveryMethod,
      })
      return { documentNo: d.document_no }
    },
  }
  const plan: QueryHandlerRegistration<{ invoiceId: string; type: string }, InvoicePlanDto> = {
    query: GetInvoicePlan,
    access: READ,
    async handle({ invoiceId, type }, ctx) {
      const inv = await deps.invoices.get(invoiceId, type)
      if (!inv) throw new NotFoundError(__('Fatura bulunamadı.'))
      return planDto(await planInvoice(deps, ctx, inv))
    },
  }
  const prepare: CommandHandlerRegistration<{ invoiceId: string; actorId: string }, void> = {
    command: PrepareDocument,
    access: RECORD,
    async handle({ invoiceId, actorId }, ctx) {
      let d = await ofInvoice(invoiceId)
      if (!d || d.status !== 'queued' || (await contents.count({ id: d.id }))) return
      if (!d.created_by && actorId) {
        await documents.update({ id: d.id }, { created_by: actorId })
        d = await load(d.id)
      }
      await prepareToSend(ctx, d)
    },
  }

  // --- Gönderim ---------------------------------------------------------------------------------

  const begin: CommandHandlerRegistration<{ id: string }, SendRequest | null> = {
    command: BeginSend,
    access: RECORD,
    async handle({ id }, ctx) {
      const d = await documents.lockForUpdate({ id })
      if (!d || d.status !== 'queued') return null
      const content = await contents.findOne({ id })
      if (!content) return null
      // Fatura, belge kuyruktayken iptal edilmiş olabilir; iptal olayı henüz işlenmemiştir. Tamamlanmış sevk iptal olmaz.
      const source = d.kind === 'eirsaliye' ? undefined : await invoiceSource(d)
      if (d.kind !== 'eirsaliye' && !source?.valid) {
        await change(ctx, d, { status: 'cancelled', status_detail: '' }, sourceText('Fatura iptal edildi; belge gönderilmedi.'))
        return null
      }
      // Kendiliğinden yenilenen deneme aynı entegratöre gider: ilk deneme ulaşmış olabilir, başkasına gönderilirse
      // fatura iki kez kesilir. Elle yeniden gönderim etkin entegratörü seçer.
      const via = d.provider_code ? viaOf(d) : await activeProvider(deps)
      const s = await loadSettings(deps)
      const taxpayer = await deps.t.taxpayers.findOne({ vkn: d.receiver_vkn })
      const stale = (at: string | undefined) => ctx.now().getTime() - (at ? Date.parse(at) : 0) > s.taxpayerCacheHours * 3_600_000
      const route =
        d.kind === 'eirsaliye'
          ? despatchRoute(
              d.receiver_vkn,
              taxpayer && {
                isUser: taxpayer.is_eirsaliye === 1,
                since: taxpayer.eirsaliye_since,
                aliases: JSON.parse(taxpayer.eirsaliye_aliases) as string[],
              },
              d.issue_date
            )
          : { vkn: d.receiver_vkn, alias: d.receiver_alias }
      await documents.updateVersioned({ id }, d.version, {
        status: 'sending',
        provider_code: via.providerCode,
        provider_environment: via.environment,
        updated_at: ctx.now().toISOString(),
      })
      return {
        via,
        document: {
          kind: d.kind,
          documentNo: d.document_no,
          uuid: d.uuid,
          receiverVkn: route.vkn,
          receiverAlias: route.alias,
          deliveryMethod: d.delivery_method,
          xml: content.xml,
        },
        issueDate: d.issue_date,
        partyVkn: d.receiver_vkn,
        recheckTaxpayer: source
          ? s.efaturaSince !== '' &&
            s.efaturaSince <= d.issue_date &&
            source.invoice.partnerId === d.partner_id &&
            // Kasada yazılan VKN/TCKN daha önce hiç sorgulanmamış olabilir.
            (source.receiver ? d.receiver_vkn !== ANONYMOUS_TCKN : !!taxpayer) &&
            stale(taxpayer?.checked_at)
          : d.receiver_vkn !== FOREIGN_VKN && stale(taxpayer?.eirsaliye_checked_at),
      }
    },
  }
  const recordSend: CommandHandlerRegistration<{ id: string; result: SendResult }, void> = {
    command: RecordSend,
    access: RECORD,
    async handle({ id, result }, ctx) {
      const d = await load(id)
      if (d.status !== 'sending') return
      if (result.outcome === 'sent') {
        const sent = await change(
          ctx,
          d,
          { status: 'sent', status_detail: '', provider_ref: result.ref, sent_at: ctx.now().toISOString() },
          sourceText('Entegratör belgeyi kabul etti.')
        )
        ctx.publish(DocumentSentV1, eventOf(sent))
        return
      }
      const { message, code } = result
      if (!result.transient) return fail(ctx, d, 'error', message, code)
      const failures = d.retry_count + 1
      if (failures >= MAX_ATTEMPTS)
        return fail(ctx, d, 'failed', __('{MAX_ATTEMPTS} denemede gönderilemedi. {message}', { MAX_ATTEMPTS, message }), code, { retry_count: failures })
      await change(ctx, d, { status: 'queued', status_detail: message, retry_count: failures }, message, code)
      await enqueue(ctx, id, retryDelayMs(failures))
    },
  }
  const send: CommandHandlerRegistration<Ref, EDocumentDetailDto> = {
    command: SendDocument,
    access: { permission: 'edocument.document.send' },
    validate: validator(readRef),
    async handle(input, ctx) {
      const d = await load(input.id)
      if (d.status !== 'queued') throw new ConflictError(__('Yalnızca kuyrukta bekleyen belge gönderilir.'))
      if (!(await contents.count({ id: d.id })))
        throw new ConflictError(__('Belgenin XML’i henüz hazırlanıyor; birkaç saniye sonra yeniden deneyin.'))
      await documents.updateVersioned({ id: d.id }, input.version, { updated_at: ctx.now().toISOString() })
      await enqueue(ctx, d.id)
      return toDetail(await load(d.id))
    },
  }
  /** Aynı numara ve ETTN ile, güncel cari ve şirket bilgilerinden yeniden üretir (iş kuralı 6). */
  async function requeue(ctx: HandlerContext, d: Doc): Promise<boolean> {
    if (!(await build(ctx, d))) return false
    const queued = await change(
      ctx,
      await load(d.id),
      { status: 'queued', status_detail: '', retry_count: 0, provider_code: '' },
      sourceText('Belge yeniden kuyruğa alındı.')
    )
    await enqueue(ctx, queued.id)
    return true
  }
  const resend: CommandHandlerRegistration<Ref, EDocumentDetailDto> = {
    command: ResendDocument,
    access: { permission: 'edocument.document.resend' },
    validate: validator(readRef),
    async handle(input, ctx) {
      const d = await load(input.id)
      if (d.version !== input.version) throw new ConflictError(__('Belge siz bakarken değişti; sayfayı yenileyin.'))
      if (canRetryCancel(d.kind, d.status, d.retry_count)) {
        await change(ctx, d, { status: d.status, status_detail: '', retry_count: 0 }, sourceText('İptal yeniden kuyruğa alındı.'))
        await enqueueCancel(ctx, d.id)
        return toDetail(await load(d.id))
      }
      if (!RESENDABLE.has(d.status)) throw new ConflictError(__('Yalnızca hatalı ya da gönderilemeyen belge yeniden gönderilir.'))
      await requeue(ctx, d)
      return toDetail(await load(d.id))
    },
  }
  const resendPending: CommandHandlerRegistration<Record<string, never>, { queued: number }> = {
    command: ResendPendingDocuments,
    access: { permission: 'edocument.document.resend' },
    async handle(_input, ctx) {
      let queued = 0
      for (const status of ['failed', 'error'] as const)
        for (const d of await documents.find({ status })) if (await requeue(ctx, d)) queued++
      for (const d of await documents.find({ status: 'queued' }))
        if (await contents.count({ id: d.id })) await enqueue(ctx, d.id)
      return { queued }
    },
  }

  // --- Durum izleme -----------------------------------------------------------------------------

  const planPolling: CommandHandlerRegistration<Record<string, never>, { documents: PolledDocument[] }> = {
    command: PlanPolling,
    access: RECORD,
    async handle(_input, ctx) {
      const stale = ctx.now().getTime() - STUCK_MS
      for (const d of await documents.find({ status: 'sending' }))
        if (Date.parse(d.updated_at) < stale) {
          const message = sourceText('Gönderimin sonucu alınamadı; aynı ETTN ile yeniden denenecek.')
          await change(ctx, d, { status: 'queued', status_detail: message }, message)
          await enqueue(ctx, d.id)
        }
      const orderBy = [['updated_at', 'asc'] as ['updated_at', 'asc']]
      // Yanıt süresi kapanan belge bir daha sorulmaz; entegratörün gecikmesi için pay bırakılır.
      const answerable = new Date(ctx.now().getTime() - ANSWER_WINDOW_MS).toISOString()
      const waiting = [
        ...(await documents.find({ status: 'sent' }, { orderBy, limit: POLL_LIMIT })),
        ...(
          await documents.select({ where: { status: 'delivered', profile: { in: [...ANSWERED_PROFILES] }, sent_at: { from: answerable } }, orderBy, limit: POLL_LIMIT })
        ),
      ]
      // Sorulan belge sıranın sonuna geçer; belge sayısı sınırı aşsa da her biri sırayla sorulur.
      const updated_at = ctx.now().toISOString()
      for (const d of waiting) await documents.update({ id: d.id }, { updated_at })
      return { documents: waiting.map((d) => ({ id: d.id, ref: d.provider_ref, via: viaOf(d) })) }
    },
  }
  const recordStatus: CommandHandlerRegistration<{ id: string; status: ProviderStatus }, void> = {
    command: RecordStatus,
    access: RECORD,
    async handle({ id, status: s }, ctx) {
      const d = await load(id)
      if (!needsPolling(d) || s.status === d.status || s.status === 'sent') return
      const at = ctx.now().toISOString()
      if (s.status === 'error') return fail(ctx, d, 'error', s.message, s.code)
      const answered = s.status === 'accepted' || s.status === 'rejected'
      const after = await change(
        ctx,
        d,
        {
          status: s.status,
          status_detail: '',
          ...(answered ? { responded_at: at, response: s.status as 'accepted' | 'rejected', response_reason: s.message } : {}),
        },
        s.message,
        s.code
      )
      if (d.status === 'sent') ctx.publish(DocumentDeliveredV1, eventOf(after))
      if (s.status !== 'rejected') return
      ctx.publish(DocumentRejectedV1, { ...eventOf(after), reason: s.message || 'Gerekçe bildirilmedi.' })
      await notify(ctx, after, {
        kind: 'edocument.document-rejected',
        title: sourceText('{receiver_name}, {document_no} numaralı {kind} reddetti', { receiver_name: d.receiver_name, document_no: d.document_no, kind: d.kind === 'eirsaliye' ? sourceText('irsaliyeyi') : sourceText('faturayı') }),
        body: `${s.message} ${d.kind === 'eirsaliye' ? sourceText('Sevk stokta geri alınmaz; mal dönerse iade kabulü açın.') : sourceText('Fatura finansta açık kalır; iptal edip doğrusunu düzenleyin ya da belgeyi gerekçesiyle kapatın.')}`.trim(),
      })
    },
  }

  // --- İptal ------------------------------------------------------------------------------------

  const checkCancel: QueryHandlerRegistration<{ invoiceId: string }, { blocker: string }> = {
    query: CheckInvoiceCancel,
    // Yalnızca engelin gerekçesini döner; iptal yetkisi finansta denetlenir.
    access: { public: true },
    async handle({ invoiceId }, ctx) {
      const d = await ofInvoice(invoiceId)
      if (!d) return { blocker: '' }
      const days = await ctx.parameters.require<number>(CANCEL_DAYS_PARAMETER, d.issue_date)
      return {
        blocker:
          cancelBlocker(
            { kind: d.kind, status: d.status, documentNo: d.document_no, issueDate: d.issue_date },
            today(ctx),
            days
          ) ?? '',
      }
    },
  }
  const closeCancelled: CommandHandlerRegistration<{ invoiceId: string; reason: string }, void> = {
    command: CloseCancelledInvoice,
    access: RECORD,
    async handle({ invoiceId, reason }, ctx) {
      const d = await ofInvoice(invoiceId)
      if (d) await close(ctx, d, sourceText('Fatura iptal edildi: {reason}', { reason }))
    },
  }
  const confirmPortal: CommandHandlerRegistration<Ref & { reason: string }, EDocumentDetailDto> = {
    command: ConfirmPortalCancellation,
    access: { permission: 'edocument.document.cancel' },
    validate: validator((r) => ({ ...readRef(r), reason: r.text('reason', { required: true, max: 500 }) ?? '' })),
    async handle(input, ctx) {
      const d = await load(input.id)
      if (d.version !== input.version) throw new ConflictError(__('Belge siz bakarken değişti; sayfayı yenileyin.'))
      if (!canConfirmPortalCancel(d.kind, d.status))
        throw new ConflictError(__('Yalnızca alıcıya gönderilmiş e-Fatura için portal iptali bildirilir.'))
      return toDetail(
        await change(
          ctx,
          d,
          { status: 'cancel_requested', status_detail: sourceText('GİB portalında iptal edildi: {reason}', { reason: input.reason }) },
          sourceText('GİB portalında iptal edildiği bildirildi: {reason}', { reason: input.reason })
        )
      )
    },
  }
  const cancelRequest: QueryHandlerRegistration<{ id: string }, { ref: string; via: ProviderKey } | null> = {
    query: GetCancelRequest,
    access: RECORD,
    async handle({ id }) {
      const d = await documents.findOne({ id })
      return d?.status === 'cancel_requested' && d.kind === 'earsiv' ? { ref: d.provider_ref, via: viaOf(d) } : null
    },
  }
  const recordCancel: CommandHandlerRegistration<
    { id: string; error?: { transient: boolean; code: string; message: string } },
    void
  > = {
    command: RecordCancel,
    access: RECORD,
    async handle({ id, error }, ctx) {
      const d = await load(id)
      if (d.status !== 'cancel_requested') return
      if (!error) {
        await change(ctx, d, { status: 'cancelled', status_detail: '' }, sourceText('e-Arşiv fatura entegratörde iptal edildi.'))
        return
      }
      const failures = d.retry_count + 1
      const message = sourceText('İptal entegratöre iletilemedi: {message}', { message: error.message })
      await change(ctx, d, { status: 'cancel_requested', status_detail: message, retry_count: failures }, message, error.code)
      // Fatura finansta iptaldir; entegratörde açık kalan belge vergi beyanını bozar. İlk kalıcı ya da onuncu geçici hatada bildirilir.
      if ((!error.transient && failures === 1) || failures === MAX_ATTEMPTS)
        await notify(ctx, d, { kind: 'edocument.cancel-failed', title: sourceText('{document_no} entegratörde iptal edilemedi', { document_no: d.document_no }), body: message })
      if (error.transient && failures < MAX_ATTEMPTS)
        await enqueueCancel(ctx, id, retryDelayMs(failures))
    },
  }

  const settle: CommandHandlerRegistration<Ref & { note: string }, EDocumentDetailDto> = {
    command: SettleRejection,
    access: { permission: 'edocument.document.cancel' },
    validate: validator((r) => ({ ...readRef(r), note: r.text('note', { required: true, max: 500 }) ?? '' })),
    async handle(input, ctx) {
      const d = await load(input.id)
      if (d.version !== input.version) throw new ConflictError(__('Belge siz bakarken değişti; sayfayı yenileyin.'))
      if (d.status !== 'rejected' || d.resolved_at) throw new ConflictError(__('Yalnızca karar bekleyen reddedilmiş belge kapatılır.'))
      await change(ctx, d, { status: 'rejected', resolved_at: ctx.now().toISOString(), resolution_note: input.note }, sourceText('Ret kapatıldı: {note}', { note: input.note }))
      return toDetail(await load(d.id))
    },
  }

  // --- Alıcıya e-posta --------------------------------------------------------------------------

  const emailDraft: QueryHandlerRegistration<{ id: string }, DocumentEmailDraftDto | null> = {
    query: GetDocumentEmail,
    access: READ,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const d = await load(id)
      if (!EMAILABLE.has(d.status)) return null
      const row = await contents.findOne({ id })
      if (!row) return null
      const content = readUbl(row.xml)
      const v = contentView(content)
      const total = v.totals.at(-1)?.value
      return {
        canSend: ctx.correspondence.canSend,
        recipient: content.customer.email,
        subject: `${v.title} ${d.document_no} · ${content.supplier.name}`,
        body: [
          sourceText('Merhaba,'),
          '',
          total
            ? sourceText('{no} numaralı, {total} tutarındaki faturanız ektedir.', { no: d.document_no, total })
            : sourceText('{no} numaralı irsaliyeniz ektedir.', { no: d.document_no }),
          sourceText('ETTN: {uuid}', { uuid: d.uuid }),
          '',
          sourceText('İyi çalışmalar dileriz.'),
          content.supplier.name,
        ].join('\n'),
      }
    },
  }
  const email: CommandHandlerRegistration<Ref & { recipient: string; subject: string; body: string }, EDocumentDetailDto> = {
    command: EmailDocument,
    access: { permission: 'edocument.document.write-message' },
    // Adres, konu ve metin kuralları yazışma servisindedir (ADR-0024).
    validate: validator((r) => ({
      ...readRef(r),
      recipient: r.text('recipient', { required: true, max: 254 }) ?? '',
      subject: r.text('subject', { required: true, max: 200 }) ?? '',
      body: r.text('body', { required: true, max: 20_000 }) ?? '',
    })),
    async handle({ id, version, ...message }, ctx) {
      const d = await load(id)
      const row = await contents.findOne({ id })
      if (!EMAILABLE.has(d.status) || !row) throw new DomainError(__('Yalnızca entegratöre iletilmiş belge alıcıya e-postayla gönderilir.'))
      await documents.updateVersioned({ id }, version, { emailed_at: ctx.now().toISOString(), updated_at: ctx.now().toISOString() })
      const data = await ctx.documents.pdf(printContent(readUbl(row.xml), await deps.refs.logo()))
      await ctx.correspondence.send(DOCUMENT_RESOURCE, id, { ...message, attachments: [{ name: `${d.document_no}.pdf`, data }] })
      await ctx.activity.note(DOCUMENT_RESOURCE, id, sourceText('Belge {recipient} adresine e-postayla gönderildi.', { recipient: message.recipient }))
      ctx.audit.resource(DOCUMENT_RESOURCE, id)
      return toDetail(await load(id))
    },
  }

  // --- Sorgular ---------------------------------------------------------------------------------

  const list: QueryHandlerRegistration<EDocumentFilter, EDocumentDto[]> = {
    query: ListEDocuments,
    access: READ,
    async handle(filter) {
      const rows = await documents.find(
        { ...(filter.kind ? { kind: filter.kind } : {}), ...(filter.status ? { status: filter.status } : {}) },
        { orderBy: [['issue_date', 'desc'], ['document_no', 'desc']] }
      )
      return Promise.all(rows.map(toDocument))
    },
  }
  const page: QueryHandlerRegistration<EDocumentPageFilter, EDocumentPageDto> = {
    query: PageEDocuments,
    access: READ,
    async handle({ kind, statuses, undecided, ...input }, ctx) {
      const found = await tablePage<Doc>(
        documents,
        {
          views: { mine: [{ created_by: ctx.principal?.userId ?? '' }], open: [{ status: { in: ['queued', 'sending', 'sent', 'error', 'failed', 'cancel_requested'] } }] },
          where: { kind, ...(statuses?.length ? { status: { in: statuses } } : {}), ...(undecided ? { status: 'rejected', resolved_at: '' } : {}) },
          orderBy: [
            ['issue_date', 'desc'],
            ['document_no', 'desc'],
          ],
        },
        readPageRequest(new InputReader(input)),
        { no: 'document_no', receiver: 'receiver_name', vkn: ({ term }) => [{ receiver_vkn: term }] }
      )
      const resendable = await documents.total({ where: { kind, status: { in: [...RESENDABLE] } } })
      return { ...found, rows: await Promise.all(found.rows.map(toDocument)), resendable }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, EDocumentDetailDto> = {
    query: GetEDocument,
    access: READ,
    validate: validator(readId),
    handle: async ({ id }) => toDetail(await load(id)),
  }
  const xml: QueryHandlerRegistration<{ id: string }, { fileName: string; xml: string }> = {
    query: GetEDocumentXml,
    access: READ,
    validate: validator(readId),
    async handle({ id }) {
      const d = await load(id)
      const content = await contents.findOne({ id })
      if (!content) throw new NotFoundError(__('Belgenin XML’i henüz oluşturulmadı.'))
      return { fileName: `${d.document_no}.xml`, xml: content.xml }
    },
  }
  const content: QueryHandlerRegistration<{ id: string }, DocumentContentDto> = {
    query: GetEDocumentContent,
    access: READ,
    validate: validator(readId),
    async handle({ id }) {
      const row = await contents.findOne({ id })
      if (!row) throw new NotFoundError(__('Belgenin XML’i henüz oluşturulmadı.'))
      return readUbl(row.xml)
    },
  }
  const pdf: QueryHandlerRegistration<{ id: string }, { fileName: string; data: Uint8Array }> = {
    query: GetEDocumentPdf,
    access: READ,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const d = await load(id)
      const row = await contents.findOne({ id })
      if (!row) throw new NotFoundError(__('Belgenin XML’i henüz oluşturulmadı.'))
      return { fileName: `${d.document_no}.pdf`, data: await ctx.documents.pdf(printContent(readUbl(row.xml), await deps.refs.logo())) }
    },
  }
  const bySource: QueryHandlerRegistration<DocumentSourceDto, EDocumentDto | null> = {
    query: GetDocumentStatusBySource,
    access: READ,
    async handle(s) {
      const d = await documents.findOne({ source_module: s.module, source_type: s.type, source_id: s.id })
      return d ? toDocument(d) : null
    },
  }

  return {
    lifecycle,
    queries: [plan, checkCancel, cancelRequest, list, page, get, emailDraft, xml, pdf, content, bySource],
    commands: [
      assign,
      prepare,
      begin,
      recordSend,
      send,
      resend,
      resendPending,
      planPolling,
      recordStatus,
      closeCancelled,
      confirmPortal,
      settle,
      email,
      recordCancel,
    ],
  }
}
