/**
 * Kullanıcının işi (Modül Kitapçığı edocument, "Çalışma alanı"; ADR-0067): yapılacaklar, kesinleşmeyi bekleyen
 * faturalar, dönem kontrolü ve kurulum rehberi. Yalnızca okur; ağa çıkmaz.
 */
import { Money, __ } from '@atlas/kernel'
import { InputReader, type QueryHandlerRegistration, type TableFilter } from '@atlas/sdk'
import {
  GetPeriodCheck,
  GetSetupStatus,
  GetWorklist,
  ListPendingInvoices,
  type DocumentKindDto,
  type InboxKindDto,
  type PendingInvoiceDto,
  type PeriodAmountDto,
  type PeriodCheckDto,
  type SetupStatusDto,
  type SetupStepDto,
  type WorkItemDto,
  type WorkKindDto,
  type WorklistDto,
} from '../contracts/index.ts'
import { daysBetween, type Status } from '../domain/document.ts'
import { today, type Ctx, type EDocumentDeps } from './deps.ts'
import { INVOICE_SOURCE } from './documents.ts'
import { VIEWS } from './inbox.ts'
import { planDto, planInvoice } from './plan.ts'
import { activeProvider, integrators } from './providers.ts'
import type { DocumentRow, InboxRow } from './rows.ts'
import { loadSettings, senderIssues, senderParty } from './settings.ts'

/** Tek ekranda gösterilen iş sayısı; kalanı listelerde görünür */
const PER_KIND = 50
const MAX_ITEMS = 200
const PENDING_LIMIT = 100
/** Bu kadar gün kalan yanıt hatalı belgelerin de önüne geçer */
const URGENT_DAYS = 2
const ORDER: readonly WorkKindDto[] = ['fix', 'cancel', 'decide', 'send', 'answer', 'convert']

const DOCUMENT_WORK: Readonly<Record<'fix' | 'cancel' | 'decide' | 'send', TableFilter<DocumentRow>>> = {
  fix: { status: { in: ['error', 'failed'] } },
  cancel: { status: 'cancel_requested', retry_count: { from: 1 } },
  decide: { status: 'rejected', resolved_at: '' },
  // Yeniden denenen belge kendiliğinden gider; yalnızca hiç gönderilmemiş belge kullanıcıyı bekler.
  send: { status: 'queued', retry_count: 0, provider_code: '' },
}
/** Yanıtı beklenen belge önce yanıtlanır; kayda alma işi yanıttan sonra doğar. */
const CONVERT: TableFilter<InboxRow> = { ...VIEWS.todo, response_state: { in: ['', 'queued', 'sent', 'expired'] } }

const documentItem = (work: WorkKindDto, d: DocumentRow): WorkItemDto => ({
  work,
  direction: 'out',
  documentKind: d.kind,
  id: d.id,
  documentNo: d.document_no,
  partnerName: d.receiver_name,
  issueDate: d.issue_date,
  total: d.total,
  currencyCode: d.currency_code,
  reason: work === 'decide' ? d.response_reason : d.status_detail,
  daysLeft: null,
})
const inboxItem = (work: WorkKindDto, r: InboxRow, date: string): WorkItemDto => ({
  work,
  direction: 'in',
  documentKind: r.kind,
  id: r.id,
  documentNo: r.document_no,
  partnerName: r.sender_name,
  issueDate: r.issue_date,
  total: r.total,
  currencyCode: r.currency_code,
  reason: r.response_error,
  daysLeft: work === 'answer' ? daysBetween(date, r.response_deadline) : null,
})

/** Para birimi başına toplam */
function amounts(rows: ReadonlyArray<{ total: string; currency_code: string }>): PeriodAmountDto[] {
  const sums = new Map<string, Money>()
  for (const r of rows) {
    const amount = Money.parse(r.total, r.currency_code)
    sums.set(r.currency_code, sums.get(r.currency_code)?.add(amount) ?? amount)
  }
  return [...sums].map(([currencyCode, m]) => ({ currencyCode, amount: m.toDecimalString() }))
}

export function workHandlers(deps: EDocumentDeps) {
  const { documents, inbox } = deps.t

  async function outgoingWork(period: TableFilter<DocumentRow> = {}) {
    const { autoSend } = await loadSettings(deps)
    const items: WorkItemDto[] = []
    const counts = { fix: 0, cancel: 0, decide: 0, send: 0 }
    for (const work of ['fix', 'cancel', 'decide', 'send'] as const) {
      if (work === 'send' && autoSend) continue
      const where = { ...period, ...DOCUMENT_WORK[work] }
      counts[work] = await documents.total({ where })
      if (counts[work])
        items.push(...(await documents.select({ where, orderBy: [['issue_date', 'asc'], ['document_no', 'asc']], limit: PER_KIND })).map((d) => documentItem(work, d)))
    }
    return { items, counts }
  }
  async function incomingWork(date: string, period: TableFilter<InboxRow> = {}) {
    // Stok kurulu değilse irsaliye yalnızca yanıtlanır.
    const convert: TableFilter<InboxRow> = { ...period, ...CONVERT, ...(deps.stock.installed() ? {} : { kind: 'efatura' }) }
    const waiting: TableFilter<InboxRow> = { ...period, ...VIEWS.waiting, response_deadline: { from: date } }
    const [answers, converts, answer, toConvert] = await Promise.all([
      inbox.select({ where: waiting, orderBy: [['response_deadline', 'asc'], ['document_no', 'asc']], limit: PER_KIND }),
      inbox.select({ where: convert, orderBy: [['received_at', 'asc'], ['document_no', 'asc']], limit: PER_KIND }),
      inbox.total({ where: waiting }),
      inbox.total({ where: convert }),
    ])
    return {
      items: [...answers.map((r) => inboxItem('answer', r, date)), ...converts.map((r) => inboxItem('convert', r, date))],
      counts: { answer, convert: toConvert },
    }
  }
  const rank = (i: WorkItemDto) => (i.daysLeft !== null && i.daysLeft <= URGENT_DAYS ? -1 : ORDER.indexOf(i.work))
  const sorted = (items: readonly WorkItemDto[]) => [...items].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_ITEMS)

  const worklist: QueryHandlerRegistration<Record<string, never>, WorklistDto> = {
    query: GetWorklist,
    access: { permission: 'edocument.workspace.read' },
    async handle(_input, ctx) {
      const [canOut, canIn] = await Promise.all([ctx.can('edocument.document.read'), ctx.can('edocument.inbox.read')])
      const out = canOut ? await outgoingWork() : undefined
      const incoming = canIn ? await incomingWork(today(ctx)) : undefined
      const [settings, active] = await Promise.all([deps.t.settings.findOne({}), activeProvider(deps)])
      const progress = await documents.total({ where: { status: { in: ['queued', 'sending'] } } })
      return {
        items: sorted([...(out?.items ?? []), ...(incoming?.items ?? [])]),
        counts: { fix: 0, cancel: 0, decide: 0, send: 0, answer: 0, convert: 0, ...out?.counts, ...incoming?.counts },
        drafts: canOut && (await ctx.can('finance.invoice.read')) ? (await deps.invoices.pending()).length : null,
        // Elle gönderilecek belge kullanıcının işidir; yolda sayılmaz.
        inProgress: canOut ? progress - (out?.counts.send ?? 0) : 0,
        testProvider: active.providerCode === 'test',
        inbox: canIn ? { syncedAt: settings?.inbox_synced_at ?? '', error: settings?.inbox_error ?? '' } : null,
      }
    },
  }

  const pending: QueryHandlerRegistration<Record<string, never>, { readonly rows: readonly PendingInvoiceDto[]; readonly total: number }> = {
    query: ListPendingInvoices,
    access: { permission: 'edocument.document.read' },
    async handle(_input, ctx) {
      const all = [...(await deps.invoices.pending())].sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate))
      const rows: PendingInvoiceDto[] = []
      for (const i of all.slice(0, PENDING_LIMIT)) {
        const invoice = await deps.invoices.get(i.id, i.type)
        if (!invoice) continue
        rows.push({
          id: i.id,
          type: i.type,
          status: i.status as PendingInvoiceDto['status'],
          partnerId: i.partnerId,
          partnerName: i.partnerName,
          invoiceDate: i.invoiceDate,
          total: i.payable,
          currencyCode: i.currencyCode,
          plan: planDto(await planInvoice(deps, ctx, invoice)),
        })
      }
      return { rows, total: all.length }
    },
  }

  async function undocumented(ctx: Ctx, from: string, to: string): Promise<Pick<PeriodCheckDto, 'undocumented' | 'drafts'>> {
    if (!(await ctx.can('finance.invoice.read'))) return { undocumented: null, drafts: null }
    const posted = await deps.invoices.posted(from, to)
    const known = new Set((await documents.find({ ...INVOICE_SOURCE })).map((d) => d.source_id))
    return {
      undocumented: posted
        .filter((i) => !known.has(i.id))
        .map((i) => ({ id: i.id, type: i.type, number: i.number, partnerName: i.partnerName, invoiceDate: i.invoiceDate, total: i.payable, currencyCode: i.currencyCode })),
      drafts: (await deps.invoices.pending()).filter((i) => i.invoiceDate >= from && i.invoiceDate <= to).length,
    }
  }
  const period: QueryHandlerRegistration<{ month: string }, PeriodCheckDto> = {
    query: GetPeriodCheck,
    access: { permission: 'edocument.document.read' },
    validate(input) {
      const r = new InputReader(input)
      const month = r.text('month', { required: true, pattern: /^20\d{2}-(?:0[1-9]|1[0-2])$/, patternMessage: __('YYYY-AA') }) ?? ''
      r.done()
      return { month }
    },
    async handle({ month }, ctx) {
      const range = { issue_date: { from: `${month}-01`, to: `${month}-31` } }
      const canIn = await ctx.can('edocument.inbox.read')
      const [outRows, inRows, outWork, inWork, finance] = await Promise.all([
        documents.select({ where: range }),
        canIn ? inbox.select({ where: range }) : [],
        outgoingWork(range),
        canIn ? incomingWork(today(ctx), range) : undefined,
        undocumented(ctx, `${month}-01`, `${month}-31`),
      ])
      const outgoing = (['efatura', 'earsiv', 'eirsaliye'] as const satisfies readonly DocumentKindDto[]).map((kind) => {
        const own = outRows.filter((d) => d.kind === kind)
        const having = (...statuses: Status[]) => own.filter((d) => statuses.includes(d.status))
        const done = having('sent', 'delivered', 'accepted')
        return {
          kind,
          done: done.length,
          amounts: kind === 'eirsaliye' ? [] : amounts(done),
          open: having('queued', 'sending', 'error', 'failed').length,
          rejected: having('rejected').length,
          cancelled: having('cancelled', 'cancel_requested').length,
        }
      })
      const incoming = canIn
        ? (['efatura', 'eirsaliye'] as const satisfies readonly InboxKindDto[]).map((kind) => {
            const own = inRows.filter((r) => r.kind === kind)
            const valid = own.filter((r) => r.response !== 'rejected')
            return {
              kind,
              total: own.length,
              amounts: kind === 'eirsaliye' ? [] : amounts(valid),
              converted: own.filter((r) => r.status === 'converted').length,
              open: valid.filter((r) => r.status === 'new' || r.response_state === 'waiting' || r.response_state === 'failed').length,
              rejected: own.length - valid.length,
              ignored: valid.filter((r) => r.status === 'ignored').length,
            }
          })
        : []
      return { month, outgoing, incoming, open: sorted([...outWork.items, ...(inWork?.items ?? [])]), ...finance }
    },
  }

  const setup: QueryHandlerRegistration<Record<string, never>, SetupStatusDto> = {
    query: GetSetupStatus,
    access: { permission: 'edocument.settings.manage' },
    async handle(_input, ctx) {
      const s = await loadSettings(deps)
      const [sender, series, active, taxpayers, unchecked] = await Promise.all([
        senderParty(deps, s),
        deps.t.series.find({ is_default: 1 }),
        activeProvider(deps),
        deps.t.taxpayers.count(),
        deps.t.taxpayers.count({ checked_at: '' }),
      ])
      const kinds = new Set(series.map((x) => x.kind))
      // İl ve ilçe ayarlar adımındadır; şirket kartının eksiği sayılmaz.
      const company = senderIssues({ ...sender, city: sender.city || '-', district: sender.district || '-' })
      const started = !!(s.efaturaSince || s.earsivSince || s.eirsaliyeSince)
      const missingSeries = (['efatura', 'earsiv', 'eirsaliye'] as const).filter((k) => !kinds.has(k))
      const labels = { efatura: __('e-Fatura'), earsiv: __('e-Arşiv'), eirsaliye: __('e-İrsaliye') }
      const provider = (await integrators(ctx)).find((p) => p.code === active.providerCode)
      const row = await deps.t.providers.findOne({ provider_code: active.providerCode, environment: active.environment })
      const steps: SetupStepDto[] = [
        { key: 'company', done: !company.length, notes: company },
        {
          key: 'provider',
          done: !!provider && active.providerCode !== 'test' && row?.test_status === 'ok',
          notes: !provider
            ? [__('Etkin entegratörün modülü kurulu değil.')]
            : active.providerCode === 'test'
              ? [__('Test entegratörü etkin: akışı deneyebilirsiniz ama belgeler GİB’e ve alıcıya gitmez.')]
              : row?.test_status === 'ok'
                ? [provider.name]
                : [__('{name} seçili; bağlantısı henüz sınanmadı ya da başarısız.', { name: provider.name })],
        },
        {
          key: 'series',
          done: kinds.has('efatura') && kinds.has('earsiv') && (kinds.has('eirsaliye') || !deps.stock.installed()),
          notes: missingSeries.length ? [__('Serisi olmayan belge türü: {kinds}.', { kinds: missingSeries.map((k) => labels[k]).join(', ') })] : [],
        },
        {
          key: 'start',
          done: started,
          notes: started ? [] : [__('Başlangıç tarihi girilmedi; faturalar e-belgeye dönüşmüyor.')],
        },
        {
          key: 'taxpayers',
          done: started && (!s.efaturaSince || (taxpayers > 0 && unchecked === 0)),
          notes: taxpayers ? [unchecked ? __('{unchecked} / {taxpayers} cari sorgu bekliyor.', { unchecked, taxpayers }) : __('{taxpayers} cari sorgulandı.', { taxpayers })] : [],
        },
      ]
      return { steps, companyId: ctx.companyId ?? '', started }
    },
  }
  return { queries: [worklist, pending, period, setup] as unknown[] }
}
