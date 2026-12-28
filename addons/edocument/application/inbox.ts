/**
 * Gelen kutusu (Modül Kitapçığı edocument, iş kuralları 12 ve 13; ADR-0044): entegratörden alma, kabul ve ret yanıtı.
 * Bu dosyadaki komutlar ağa çıkmaz; alma ve yanıt arka plan işlerindedir (jobs.ts). Dönüştürme inbox-convert.ts'tedir.
 */
import { ConflictError, DomainError, NotFoundError, __, sourceText } from '@atlas/kernel'
import {
  defineCommand,
  defineQuery,
  InputReader,
  localDate,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
  type TableFilter,
} from '@atlas/sdk'
import {
  GetInboxDocument,
  GetInboxSummary,
  GetInboxPdf,
  GetInboxXml,
  IgnoreInbox,
  InboxReceivedV1,
  PageInbox,
  RespondInbox,
  SyncInbox,
  type InboxDetailDto,
  type InboxDocumentDto,
  type InboxKindDto,
  type InboxPageDto,
  type InboxPageFilter,
  type InboxResponseLineDto,
  type InboxSummaryDto,
  type IncomingDocument,
  type IncomingResponse,
} from '../contracts/index.ts'
import { rounded, scaled } from '../domain/bill-lines.ts'
import { MAX_ATTEMPTS, daysBetween, retryDelayMs } from '../domain/document.ts'
import { readUbl } from '../domain/ubl-reader.ts'
import { XmlReadError } from '../domain/xml-reader.ts'
import { printContent } from './content-view.ts'
import {
  DESPATCH_RESPONSE_DAYS_PARAMETER,
  INBOX_RESOURCE,
  INVOICE_RESPONSE_DAYS_PARAMETER,
  RECORD,
  failOn,
  readId,
  readRef,
  today,
  validator,
  type EDocumentDeps,
  type Ref,
} from './deps.ts'
import { RespondInboxJob, SyncInboxJob } from './job-definitions.ts'
import type { ProviderKey } from './providers.ts'
import type { InboxRow } from './rows.ts'
import { loadSettings } from './settings.ts'

export const INBOX_READ = { permission: 'edocument.inbox.read' } as const
export const INBOX_CONVERT = { permission: 'edocument.inbox.convert' } as const
const DAY = 86_400_000
/** Yanıt süresinin bitmesine bu kadar gün kala bildirilir */
const REMIND_DAYS = 2

// --- Modül içi komutlar -------------------------------------------------------------------------

/** Nereden devam edileceği; gelen kutusu kapalıysa null */
export const GetInboxCursor = defineQuery<Record<string, never>, { since: string } | null>('edocument.get-inbox-cursor.v1')
/** Belgeyi kaydeder; daha önce alınmışsa ya da okunamıyorsa kayıt açılmaz. */
export const ReceiveInbox = defineCommand<
  { via: ProviderKey; document: IncomingDocument },
  { outcome: 'received' | 'known' } | { outcome: 'unreadable'; reason: string }
>('edocument.receive-inbox.v1')
/** `received`: bu alışta gelen yeni belge sayısı */
export const FinishInboxSync = defineCommand<{ received: number; error: string }, void>('edocument.finish-inbox-sync.v1')
/** Süresi dolan yanıtları kapatır, dolmak üzere olanları bildirir. */
export const ReviewInboxDeadlines = defineCommand<Record<string, never>, void>('edocument.review-inbox-deadlines.v1')
export const GetInboxResponse = defineQuery<{ id: string }, { via: ProviderKey; response: IncomingResponse } | null>(
  'edocument.get-inbox-response.v1'
)
export const RecordInboxResponse = defineCommand<
  { id: string; error?: { transient: boolean; code: string; message: string } },
  void
>('edocument.record-inbox-response.v1')

// --- Ortak --------------------------------------------------------------------------------------

export async function loadInbox(deps: EDocumentDeps, id: string): Promise<InboxRow> {
  const row = await deps.t.inbox.findOne({ id })
  if (!row) throw new NotFoundError(__('Gelen belge bulunamadı.'))
  return row
}
export async function inboxContent(deps: EDocumentDeps, id: string) {
  const content = await deps.t.inboxContents.findOne({ id })
  if (!content) throw new NotFoundError(__('Gelen belgenin içeriği bulunamadı.'))
  return content.xml
}
/** Oluşan ya da bağlanan kayıt; sonradan silinmiş ya da iptal edilmişse null ve belge yeniden dönüştürülebilir. */
export async function liveTarget(deps: EDocumentDeps, r: InboxRow): Promise<InboxDocumentDto['target']> {
  if (!r.target_type || !r.target_id) return null
  const found = r.target_type === 'bill' ? await deps.bills.find(r.target_id) : await deps.stock.receipt(r.target_id)
  return found ? { type: r.target_type, id: found.id, number: found.number || r.target_no } : null
}
const OPEN_RESPONSE = new Set<InboxRow['response_state']>(['waiting', 'failed'])
const canRespond = (r: InboxRow, date: string) => OPEN_RESPONSE.has(r.response_state) && date <= r.response_deadline

/** Belgenin bütünüyle kabulü; gönderene arka plan işi iletir. */
export function acceptance(
  ctx: Pick<HandlerContext, 'now' | 'principal'>,
  r: InboxRow,
  lines: ReadonlyArray<{ readonly no: string; readonly qty: string }>
): Partial<InboxRow> {
  if (!canRespond(r, today(ctx))) throw new DomainError(__('Bu belge yanıt beklemiyor; yanıt vermeden kayda alın.'))
  return {
    response: 'accepted',
    response_state: 'queued',
    response_reason: '',
    response_lines: JSON.stringify(r.kind === 'eirsaliye' ? lines.map((l) => ({ lineNo: l.no, received: rounded(scaled(l.qty), 3), rejected: '0.000' })) : []),
    response_error: '',
    responded_at: ctx.now().toISOString(),
    responded_by: ctx.principal?.userId ?? null,
    retry_count: 0,
  }
}

/** Listenin hazır görünümleri */
export const VIEWS: Readonly<Record<NonNullable<InboxPageFilter['view']>, TableFilter<InboxRow>>> = {
  todo: { status: 'new', response: { in: ['', 'accepted'] } },
  waiting: { response_state: { in: ['waiting', 'failed'] } },
  converted: { status: 'converted' },
  rejected: { response: 'rejected' },
  ignored: { status: 'ignored' },
}

const toInbox = (r: InboxRow, date: string): InboxDocumentDto => ({
  id: r.id,
  kind: r.kind,
  documentNo: r.document_no,
  uuid: r.uuid,
  profile: r.profile,
  documentType: r.document_type,
  senderVkn: r.sender_vkn,
  senderName: r.sender_name,
  issueDate: r.issue_date,
  currencyCode: r.currency_code,
  total: r.total,
  status: r.status,
  response: r.response,
  responseState: r.response_state,
  responseReason: r.response_reason,
  responseError: r.response_error,
  responseDeadline: r.response_deadline,
  daysLeft: OPEN_RESPONSE.has(r.response_state) ? daysBetween(date, r.response_deadline) : null,
  respondedAt: r.responded_at,
  target: r.target_type && r.target_id ? { type: r.target_type, id: r.target_id, number: r.target_no } : null,
  receivedAt: r.received_at,
  version: r.version,
  createdAt: r.created_at,
})
export async function inboxDetail(deps: EDocumentDeps, ctx: Pick<HandlerContext, 'now'>, id: string): Promise<InboxDetailDto> {
  const r = await loadInbox(deps, id)
  const target = await liveTarget(deps, r)
  return {
    ...toInbox(r, today(ctx)),
    // Kaydı silinen belge yeniden işlem bekler.
    status: r.status === 'converted' && !target ? 'new' : r.status,
    target,
    content: readUbl(await inboxContent(deps, id)),
    responseLines: JSON.parse(r.response_lines) as InboxResponseLineDto[],
    canRespond: canRespond(r, today(ctx)),
    canConvert: !target && r.response !== 'rejected' && r.status !== 'ignored',
  }
}
export const inboxLink = (r: Pick<InboxRow, 'id' | 'kind'>) => `/edocument/${r.kind === 'efatura' ? 'inbox-efatura' : 'inbox-eirsaliye'}/${r.id}`

export function inboxHandlers(deps: EDocumentDeps) {
  const { inbox, inboxContents, settings } = deps.t

  async function notify(ctx: HandlerContext, kind: string, title: string, body: string, r?: InboxRow): Promise<void> {
    const { inboxUserIds } = await loadSettings(deps)
    if (inboxUserIds.length)
      await ctx.notifications.notify(inboxUserIds, {
        kind,
        title,
        body,
        link: r ? inboxLink(r) : '/edocument/workspace',
        ...(r ? { resource: { type: INBOX_RESOURCE, id: r.id } } : {}),
        includeActor: true,
      })
  }

  // --- Alma -------------------------------------------------------------------------------------

  const cursor: QueryHandlerRegistration<Record<string, never>, { since: string } | null> = {
    query: GetInboxCursor,
    access: RECORD,
    async handle(_input, ctx) {
      const s = await loadSettings(deps)
      if (!s.efaturaSince && !s.eirsaliyeSince) return null
      const last = (await settings.findOne({}))?.inbox_synced_at
      // Entegratöre geç düşen belge kaçmasın diye alınan aralık üst üste biner; yinelenen ETTN ayıklanır.
      const from = last ? Date.parse(last) - 7 * DAY : ctx.now().getTime() - 30 * DAY
      return { since: new Date(from).toISOString() }
    },
  }
  const receive: CommandHandlerRegistration<
    { via: ProviderKey; document: IncomingDocument },
    { outcome: 'received' | 'known' } | { outcome: 'unreadable'; reason: string }
  > = {
    command: ReceiveInbox,
    access: RECORD,
    async handle({ via, document }, ctx) {
      let d
      try {
        d = readUbl(document.xml)
        if (!/^\d{10,11}$/.test(d.supplier.taxId)) throw new XmlReadError(__('Gönderenin VKN’si yok.'))
      } catch (error) {
        if (!(error instanceof XmlReadError)) throw error
        return { outcome: 'unreadable', reason: error.message }
      }
      if (await inbox.findOne({ uuid: d.uuid })) return { outcome: 'known' }
      const kind: InboxKindDto = d.kind === 'invoice' ? 'efatura' : 'eirsaliye'
      const at = ctx.now().toISOString()
      const receivedAt = Number.isNaN(Date.parse(document.receivedAt)) ? at : new Date(document.receivedAt).toISOString()
      const answered = kind === 'eirsaliye' || d.profile === 'TICARIFATURA'
      let deadline = ''
      if (answered) {
        const days = await ctx.parameters.require<number>(
          kind === 'efatura' ? INVOICE_RESPONSE_DAYS_PARAMETER : DESPATCH_RESPONSE_DAYS_PARAMETER,
          d.issueDate
        )
        deadline = localDate(new Date(Date.parse(receivedAt) + days * DAY))
      }
      const row: InboxRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        kind,
        uuid: d.uuid,
        document_no: d.number,
        profile: d.profile,
        document_type: d.type,
        sender_vkn: d.supplier.taxId,
        sender_name: d.supplier.name || d.supplier.taxId,
        issue_date: d.issueDate,
        currency_code: d.currency,
        total: rounded(scaled(d.totals.payable), 2),
        status: 'new',
        response: '',
        response_state: answered ? 'waiting' : '',
        response_reason: '',
        response_lines: '[]',
        response_deadline: deadline,
        response_error: '',
        responded_at: '',
        responded_by: null,
        retry_count: 0,
        reminded: 0,
        target_type: '',
        target_id: '',
        target_no: '',
        provider_code: via.providerCode,
        provider_environment: via.environment,
        provider_ref: document.ref,
        received_at: receivedAt,
        version: 1,
        created_at: at,
        updated_at: at,
      }
      await inbox.insert(row)
      await inboxContents.insert({ id: row.id, company_id: row.company_id, xml: document.xml })
      ctx.audit.resource(INBOX_RESOURCE, row.id, { documentNo: { after: row.document_no }, status: { after: row.status } })
      ctx.publish(InboxReceivedV1, { inboxId: row.id, kind, documentNo: row.document_no, uuid: row.uuid })
      return { outcome: 'received' }
    },
  }
  const finish: CommandHandlerRegistration<{ received: number; error: string }, void> = {
    command: FinishInboxSync,
    access: RECORD,
    async handle({ received, error }, ctx) {
      const row = await settings.findOne({})
      if (!row) return
      // Ayar formunun sürümü değişmez; alma, açık formu geçersiz kılmamalı. Hatalı alışta kalınan yer korunur.
      await settings.update({ id: row.id }, { inbox_error: error, ...(error && !received ? {} : { inbox_synced_at: ctx.now().toISOString() }) })
      if (received)
        await notify(ctx, 'edocument.inbox-received', `${received} yeni e-belge geldi`, sourceText('Gelen kutusunda inceleyip yanıtlayın ya da kayda dönüştürün.'))
    },
  }
  const sync: CommandHandlerRegistration<Record<string, never>, void> = {
    command: SyncInbox,
    access: INBOX_READ,
    async handle(_input, ctx) {
      const s = await loadSettings(deps)
      if (!s.efaturaSince && !s.eirsaliyeSince)
        throw new ConflictError(__('Gelen kutusu e-Fatura ya da e-İrsaliye kullanımı açılınca çalışır; e-Belge ayarlarından başlangıç tarihi girin.'))
      await ctx.jobs.enqueue(SyncInboxJob, undefined, { uniqueKey: 'manual' })
    },
  }
  const deadlines: CommandHandlerRegistration<Record<string, never>, void> = {
    command: ReviewInboxDeadlines,
    access: RECORD,
    async handle(_input, ctx) {
      const date = today(ctx)
      const updated_at = ctx.now().toISOString()
      for (const r of await inbox.select({ where: VIEWS.waiting })) {
        if (r.response_deadline < date) {
          // Yanıt süresi dolan belge kabul edilmiş sayılır (iş kuralı 13).
          await inbox.updateVersioned({ id: r.id }, r.version, { response: 'accepted', response_state: 'expired', response_error: '', updated_at })
          ctx.audit.resource(INBOX_RESOURCE, r.id, { responseState: { before: r.response_state, after: 'expired' } })
        } else if (!r.reminded && daysBetween(date, r.response_deadline) <= REMIND_DAYS) {
          await inbox.update({ id: r.id }, { reminded: 1 })
          const last = r.response_deadline.split('-').reverse().join('.')
          await notify(ctx, 'edocument.inbox-deadline', sourceText('{document_no} için yanıt süresi doluyor', { document_no: r.document_no }), sourceText('{sender_name} belgesine {last} gününe kadar yanıt verilmezse kabul edilmiş sayılır.', { sender_name: r.sender_name, last }), r)
        }
      }
    },
  }

  // --- Yanıt ------------------------------------------------------------------------------------

  type RespondInput = Ref & { accept: boolean; reason?: string; lines?: ReadonlyArray<{ lineNo: string; rejected: string }> }
  const respond: CommandHandlerRegistration<RespondInput, InboxDetailDto> = {
    command: RespondInbox,
    access: { permission: 'edocument.inbox.respond' },
    validate: validator((r, input) => {
      const accept = r.bool('accept')
      if (accept === undefined) r.issues.push({ path: 'accept', message: __('kabul ya da ret seçin') })
      const reason = r.text('reason', { max: 500 }) ?? ''
      if (accept === false && !reason) r.issues.push({ path: 'reason', message: __('rette gerekçe zorunlu') })
      const raw = (input as { lines?: unknown } | null)?.lines
      if (raw !== undefined && !Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('liste olmalı') })
      const lines = (Array.isArray(raw) ? raw : []).slice(0, 1000).map((item, i) => {
        const l = new InputReader(item)
        const out = {
          lineNo: l.text('lineNo', { required: true, max: 20 }) ?? '',
          rejected: (l.text('rejected', { pattern: /^\d{1,12}(?:[.,]\d{1,3})?$/, patternMessage: __('en çok 3 ondalıklı sayı') }) ?? '0').replace(',', '.'),
        }
        r.absorb(`lines.${i}`, l)
        return out
      })
      return { ...readRef(r), accept: accept ?? false, reason, lines }
    }),
    async handle(input, ctx) {
      const r = await loadInbox(deps, input.id)
      if (r.version !== input.version) throw new ConflictError(__('Belge siz bakarken değişti; sayfayı yenileyin.'))
      if (!r.response_state) throw new DomainError(__('Temel faturaya uygulamadan yanıt verilmez; itiraz noter ya da KEP ile yapılır.'))
      if (!canRespond(r, today(ctx)))
        throw new DomainError(OPEN_RESPONSE.has(r.response_state) ? __('Yanıt süresi doldu; belge kabul edilmiş sayılır.') : __('Bu belge zaten yanıtlandı.'))
      if (!input.accept && (await liveTarget(deps, r)))
        throw new DomainError(__('Kayda dönüştürülmüş belge reddedilmez; önce oluşan taslak faturayı silin ya da mal kabulü iptal edin.'))
      let lines: InboxResponseLineDto[] = []
      if (r.kind === 'eirsaliye') {
        const given = new Map((input.lines ?? []).map((l, i) => [l.lineNo, { ...l, i }]))
        const content = readUbl(await inboxContent(deps, r.id))
        lines = content.lines.map((l) => {
          const qty = scaled(l.qty)
          const line = given.get(l.no)
          const rejected = input.accept ? scaled(line?.rejected ?? '0') : qty
          if (rejected > qty) failOn([{ path: `lines.${line!.i}.rejected`, message: __('sevk miktarını aşamaz') }])
          return { lineNo: l.no, received: rounded(qty - rejected, 3), rejected: rounded(rejected, 3) }
        })
        if (input.accept && lines.length && lines.every((l) => !/[1-9]/.test(l.received)))
          throw new DomainError(__('Bütün satırlar reddedildi; irsaliyeyi reddedin.'))
        if (lines.some((l) => /[1-9]/.test(l.rejected)) && !input.reason) failOn([{ path: 'reason', message: __('reddedilen miktarın gerekçesi zorunlu') }])
      }
      await inbox.updateVersioned({ id: r.id }, r.version, {
        response: input.accept ? 'accepted' : 'rejected',
        response_state: 'queued',
        response_reason: input.reason ?? '',
        response_lines: JSON.stringify(lines),
        response_error: '',
        responded_at: ctx.now().toISOString(),
        responded_by: ctx.principal?.userId ?? null,
        retry_count: 0,
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(INBOX_RESOURCE, r.id, { response: { before: r.response, after: input.accept ? 'accepted' : 'rejected' } })
      await ctx.jobs.enqueue(RespondInboxJob, { inboxId: r.id })
      return inboxDetail(deps, ctx, r.id)
    },
  }
  const pending: QueryHandlerRegistration<{ id: string }, { via: ProviderKey; response: IncomingResponse } | null> = {
    query: GetInboxResponse,
    access: RECORD,
    async handle({ id }) {
      const r = await inbox.findOne({ id })
      if (!r || r.response_state !== 'queued') return null
      return {
        via: { providerCode: r.provider_code, environment: r.provider_environment },
        response: {
          ref: r.provider_ref,
          kind: r.kind,
          uuid: r.uuid,
          accept: r.response === 'accepted',
          reason: r.response_reason,
          lines: JSON.parse(r.response_lines) as InboxResponseLineDto[],
        },
      }
    },
  }
  const record: CommandHandlerRegistration<{ id: string; error?: { transient: boolean; code: string; message: string } }, void> = {
    command: RecordInboxResponse,
    access: RECORD,
    async handle({ id, error }, ctx) {
      const r = await loadInbox(deps, id)
      if (r.response_state !== 'queued') return
      const updated_at = ctx.now().toISOString()
      if (!error) {
        await inbox.updateVersioned({ id }, r.version, { response_state: 'sent', response_error: '', updated_at })
        ctx.audit.resource(INBOX_RESOURCE, id, { responseState: { before: 'queued', after: 'sent' } })
        return
      }
      const failures = r.retry_count + 1
      if (error.transient && failures < MAX_ATTEMPTS) {
        await inbox.updateVersioned({ id }, r.version, { response_error: error.message, retry_count: failures, updated_at })
        await ctx.jobs.enqueue(RespondInboxJob, { inboxId: id }, { delayMs: retryDelayMs(failures) })
        return
      }
      // Yanıt alıcıya ulaşmadı: kullanıcı yeniden yanıtlayabilsin diye karar geri alınır.
      await inbox.updateVersioned({ id }, r.version, { response: '', response_state: 'failed', response_error: error.message, retry_count: failures, updated_at })
      await notify(ctx, 'edocument.inbox-response-failed', sourceText('{document_no} için yanıt iletilemedi', { document_no: r.document_no }), sourceText('{message} Son yanıt günü {reverse}.', { message: error.message, reverse: r.response_deadline.split('-').reverse().join('.') }), r)
    },
  }
  const ignore: CommandHandlerRegistration<{ id: string; version: number; ignored: boolean }, InboxDetailDto> = {
    command: IgnoreInbox,
    access: INBOX_CONVERT,
    validate: validator((r) => ({ ...readRef(r), ignored: r.bool('ignored') ?? true })),
    async handle(input, ctx) {
      const r = await loadInbox(deps, input.id)
      if (await liveTarget(deps, r)) throw new ConflictError(__('Kayda dönüştürülmüş belge yok sayılmaz.'))
      const status = input.ignored ? 'ignored' : 'new'
      await inbox.updateVersioned({ id: r.id }, input.version, { status, updated_at: ctx.now().toISOString() })
      ctx.audit.resource(INBOX_RESOURCE, r.id, { status: { before: r.status, after: status } })
      return inboxDetail(deps, ctx, r.id)
    },
  }

  // --- Sorgular ---------------------------------------------------------------------------------

  const page: QueryHandlerRegistration<InboxPageFilter, InboxPageDto> = {
    query: PageInbox,
    access: INBOX_READ,
    async handle({ kind, view, ...input }, ctx) {
      const found = await tablePage<InboxRow>(
        inbox,
        {
          views: { open: [VIEWS.todo] },
          where: { kind, ...(view ? VIEWS[view] : {}) },
          orderBy: [
            ['received_at', 'desc'],
            ['document_no', 'desc'],
          ],
        },
        readPageRequest(new InputReader(input)),
        { no: 'document_no', sender: 'sender_name', vkn: ({ term }) => [{ sender_vkn: term }] }
      )
      const s = await settings.findOne({})
      return { ...found, rows: found.rows.map((r) => toInbox(r, today(ctx))), syncedAt: s?.inbox_synced_at ?? '', syncError: s?.inbox_error ?? '' }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, InboxDetailDto> = {
    query: GetInboxDocument,
    access: INBOX_READ,
    validate: validator(readId),
    handle: ({ id }, ctx) => inboxDetail(deps, ctx, id),
  }
  const xml: QueryHandlerRegistration<{ id: string }, { fileName: string; xml: string }> = {
    query: GetInboxXml,
    access: INBOX_READ,
    validate: validator(readId),
    async handle({ id }) {
      const r = await loadInbox(deps, id)
      return { fileName: `${r.document_no.replace(/[^\w-]/g, '_')}.xml`, xml: await inboxContent(deps, id) }
    },
  }
  const pdf: QueryHandlerRegistration<{ id: string }, { fileName: string; data: Uint8Array }> = {
    query: GetInboxPdf,
    access: INBOX_READ,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const r = await loadInbox(deps, id)
      return { fileName: `${r.document_no.replace(/[^\w-]/g, '_')}.pdf`, data: await ctx.documents.pdf(printContent(readUbl(await inboxContent(deps, id)))) }
    },
  }
  const summary: QueryHandlerRegistration<Record<string, never>, InboxSummaryDto> = {
    query: GetInboxSummary,
    access: INBOX_READ,
    async handle(_input, ctx) {
      const count = (where: TableFilter<InboxRow>) => inbox.total({ where })
      const both = async (where: TableFilter<InboxRow>) => ({
        efatura: await count({ kind: 'efatura', ...where }),
        eirsaliye: await count({ kind: 'eirsaliye', ...where }),
      })
      const soon = localDate(new Date(ctx.now().getTime() + REMIND_DAYS * DAY))
      return {
        todo: await both(VIEWS.todo),
        waiting: await both(VIEWS.waiting),
        urgent: (await inbox.select({ where: VIEWS.waiting })).filter((r) => r.response_deadline <= soon).length,
        failed: await count({ response_state: 'failed' }),
      }
    },
  }
  return {
    queries: [cursor, pending, page, get, xml, pdf, summary] as unknown[],
    commands: [receive, finish, sync, deadlines, respond, record, ignore] as unknown[],
  }
}
