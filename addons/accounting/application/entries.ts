/**
 * Yevmiye fişi: taslak → kesinleşmiş → ters kayıtlı (Modül Kitapçığı accounting, "Durum makinesi", iş kuralı
 * 1, 2, 3, 11 ve 12). Kesinleşmiş fiş değişmez; düzeltme ters fişle yapılır.
 */
import { ConflictError, DomainError, Money, NotFoundError, ValidationError, convertMoney, __, sourceText } from '@atlas/kernel'
import {
  defineCommand,
  ID,
  InputReader,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type InputIssue,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CreateJournalEntry,
  DeleteJournalEntry,
  EntryPostedV1,
  GetEntriesBySource,
  GetEntryLookups,
  GetJournalEntry,
  ListJournalEntries,
  PostJournalEntry,
  ReverseJournalEntry,
  UpdateJournalEntry,
  PageJournalEntries,
  type JournalEntryDetailDto,
  type JournalEntryDto,
  type JournalEntryInput,
  type JournalLineInput,
  type SourceRefDto,
} from '../contracts/index.ts'
import { DOCUMENT_TYPES, LOCAL_CURRENCY, balanceIssues, totals, type EntryStatus } from '../domain/entry.ts'
import { local } from '../domain/ledger.ts'
import {
  APPROVAL_ENTRY,
  DATE,
  ENTRY_RESOURCE,
  ENTRY_SEQUENCE,
  failOn,
  readId,
  readRef,
  today,
  validator,
  type AccountingDeps,
  type Ctx,
  type Ref,
} from './deps.ts'
import { accountIssue } from './accounts.ts'
import { activeOpening } from './book.ts'
import { checkPeriod, eventPeriodIssue, findPeriod } from './periods.ts'
import type { EntryRow, LineRow, PeriodRow } from './rows.ts'
import { loadSettings } from './settings.ts'

const READ = { permission: 'accounting.entry.read' } as const
const CREATE = { permission: 'accounting.entry.create' } as const
const MANUAL_TYPES = ['general', 'receipt', 'payment', 'opening', 'adjustment']
const MAX_LINES = 200

// --- Girdi --------------------------------------------------------------------------------------

/** "1250,50" → "1250.50"; binlik ayırıcı kabul edilmez. Boş ya da sıfır tutar yok sayılır. */
function readAmount(r: InputReader, path: string): string {
  const v = (
    r.text(path, {
      pattern: /^\d{1,12}(?:[.,]\d{1,2})?$/,
      patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar'),
    }) ?? ''
  ).replace(',', '.')
  return /[1-9]/.test(v) ? v : ''
}

function readLine(r: InputReader): JournalLineInput {
  const debit = readAmount(r, 'debit')
  const credit = readAmount(r, 'credit')
  if (debit && credit) r.issues.push({ path: 'credit', message: __('borç ve alacak aynı satırda olamaz') })
  else if (!debit && !credit && !r.issues.length) r.issues.push({ path: 'debit', message: __('borç ya da alacak tutarı girin') })
  const documentType = r.text('documentType') as JournalLineInput['documentType']
  if (documentType && !DOCUMENT_TYPES.includes(documentType))
    r.issues.push({ path: 'documentType', message: __('geçersiz belge türü') })
  const rate = (
    r.text('rate', { pattern: /^\d{1,9}(?:[.,]\d{1,6})?$/, patternMessage: __('en çok 6 ondalıklı kur') }) ?? ''
  ).replace(',', '.')
  if (rate && !/[1-9]/.test(rate)) r.issues.push({ path: 'rate', message: __('sıfırdan büyük olmalı') })
  const optional = {
    debit,
    credit,
    rate,
    currencyCode: r.text('currencyCode', { pattern: /^[A-Z]{3}$/, patternMessage: __('üç harfli para birimi kodu') }),
    partnerId: r.text('partnerId', { pattern: ID, patternMessage: __('cari bulunamadı') }),
    costCenterId: r.text('costCenterId', { pattern: ID, patternMessage: __('masraf merkezi bulunamadı') }),
    description: r.text('description', { max: 300 }),
    documentType,
    documentNo: r.text('documentNo', { max: 50 }),
    documentDate: r.text('documentDate', { pattern: DATE, patternMessage: __('YYYY-AA-GG') }),
  }
  return {
    accountCode: r.text('accountCode', { required: true, max: 40 }) ?? '',
    ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v)),
  }
}

function readEntry(r: InputReader, input: unknown): JournalEntryInput {
  const type = r.text('type', { required: true }) ?? ''
  if (type && !MANUAL_TYPES.includes(type)) r.issues.push({ path: 'type', message: __('geçersiz fiş türü') })
  const date = r.text('date', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const raw = (input as { lines?: unknown } | null)?.lines
  const items = Array.isArray(raw) ? raw : []
  if (!items.length) r.issues.push({ path: 'lines', message: __('en az bir satır girin') })
  if (items.length > MAX_LINES) r.issues.push({ path: 'lines', message: __('en çok {MAX_LINES} satır olabilir', { MAX_LINES }) })
  const lines = items.slice(0, MAX_LINES).map((item, i) => {
    const child = new InputReader(item)
    const line = readLine(child)
    r.absorb(`lines.${i}`, child)
    return line
  })
  return {
    type: type as JournalEntryInput['type'],
    description: r.text('description', { max: 500 }) ?? '',
    ...(date ? { date } : {}),
    lines,
  }
}

// --- Okuma --------------------------------------------------------------------------------------

function toEntry(r: EntryRow, numbers: ReadonlyMap<string, string>): JournalEntryDto {
  return {
    id: r.id,
    number: r.number ?? '',
    journalNo: r.journal_no,
    date: r.date,
    type: r.type,
    status: r.status,
    description: r.description,
    totalDebit: r.total_debit,
    totalCredit: r.total_credit,
    isBalanced: r.total_debit === r.total_credit,
    source: r.source_module
      ? { module: r.source_module, event: r.source_event, type: r.source_type, id: r.source_id, no: r.source_no }
      : null,
    reversalOf: r.reversal_of_id ? { id: r.reversal_of_id, number: numbers.get(r.reversal_of_id) ?? '' } : null,
    reversalReason: r.reversal_reason,
    approvalRequestId: r.approval_request_id,
    version: r.version,
  }
}

const linesOf = (deps: AccountingDeps, entryId: string) =>
  deps.t.lines.find({ entry_id: entryId }, { orderBy: [['sequence', 'asc']] })

export async function entryDetail(deps: AccountingDeps, id: string): Promise<JournalEntryDetailDto> {
  const r = await deps.t.entries.findOne({ id })
  if (!r) throw new NotFoundError(__('Fiş bulunamadı.'))
  const original = r.reversal_of_id ? await deps.t.entries.findOne({ id: r.reversal_of_id }) : undefined
  const reversal = r.status === 'reversed' ? await deps.t.entries.findOne({ reversal_of_id: r.id }) : undefined
  const accounts = new Map((await deps.t.accounts.find({})).map((a) => [a.id, a]))
  const centers = new Map((await deps.t.costCenters.find({})).map((c) => [c.id, c.code]))
  return {
    ...toEntry(r, new Map(original ? [[original.id, original.number ?? '']] : [])),
    reversedBy: reversal ? { id: reversal.id, number: reversal.number ?? '' } : null,
    lines: (await linesOf(deps, id)).map((l) => ({
      id: l.id,
      accountId: l.account_id,
      accountCode: accounts.get(l.account_id)!.code,
      accountName: accounts.get(l.account_id)!.name,
      debit: l.debit,
      credit: l.credit,
      currencyCode: l.currency_code,
      amountCurrency: l.amount_currency,
      rate: l.rate,
      partnerId: l.partner_id,
      partnerCode: l.partner_code,
      partnerName: l.partner_name,
      costCenterId: l.cost_center_id,
      costCenterCode: centers.get(l.cost_center_id ?? '') ?? '',
      description: l.description,
      documentType: l.document_type,
      documentNo: l.document_no,
      documentDate: l.document_date,
    })),
  }
}

// --- Kurallar -----------------------------------------------------------------------------------

/** Tarihin dönemini bulur; kayda kapalıysa `date` alanında hata verir. */
export async function requirePeriod(deps: AccountingDeps, ctx: Ctx, date: string): Promise<PeriodRow> {
  const period = await findPeriod(deps, date)
  const check = await checkPeriod(ctx, date, period)
  if (!check.open) failOn([{ path: 'date', message: check.reason }])
  return period!
}

export type NewLine = Omit<LineRow, 'id' | 'company_id' | 'entry_id' | 'sequence' | 'period_id' | 'is_posted'>

async function resolveLines(
  deps: AccountingDeps,
  date: string,
  period: PeriodRow,
  lines: readonly JournalLineInput[]
): Promise<NewLine[]> {
  const issues: InputIssue[] = []
  const costSet = (await deps.t.years.findOne({ id: period.fiscal_year_id }))!.cost_set
  const currencies = new Set(await deps.refs.currencies())
  const out: NewLine[] = []
  for (const [i, l] of lines.entries()) {
    const fail = (field: string, message: string) => issues.push({ path: `lines.${i}.${field}`, message })
    const account = await deps.t.accounts.findOne({ code: l.accountCode })
    const problem = accountIssue(account, costSet)
    if (problem) {
      fail('accountCode', problem)
      continue
    }
    const partner = l.partnerId ? await deps.partners.get(l.partnerId) : undefined
    if (l.partnerId && !partner) fail('partnerId', __('cari bulunamadı'))
    else if (partner && !partner.isActive) fail('partnerId', __('pasif cari seçilemez'))
    else if (!partner && account!.requires_partner) fail('partnerId', __('{code} hesabı cari ister', { code: account!.code }))

    const center = l.costCenterId ? await deps.t.costCenters.findOne({ id: l.costCenterId }) : undefined
    if (l.costCenterId && !center) fail('costCenterId', __('masraf merkezi bulunamadı'))
    else if (center && !center.is_active) fail('costCenterId', __('pasif masraf merkezi seçilemez'))
    else if (!center && account!.requires_cost_center)
      fail('costCenterId', __('{code} hesabı masraf merkezi ister', { code: account!.code }))

    const currency = l.currencyCode ?? account!.currency_code ?? LOCAL_CURRENCY
    if (account!.currency_code && currency !== account!.currency_code) {
      fail('currencyCode', __('hesap yalnızca {currency_code} kayıt alır', { currency_code: account!.currency_code }))
      continue
    }
    if (currency !== LOCAL_CURRENCY && !currencies.has(currency)) {
      fail('currencyCode', __('tanımlı bir para birimi değil'))
      continue
    }
    const rate = currency === LOCAL_CURRENCY ? '1' : (l.rate ?? (await deps.refs.rate(currency, date)))
    if (!rate) {
      fail('rate', __('{date} için {currency} kuru yok; kuru girin', { date, currency }))
      continue
    }
    const amount = Money.parse(l.debit ?? l.credit!, currency)
    const local = currency === LOCAL_CURRENCY ? amount : convertMoney(amount, rate, LOCAL_CURRENCY)
    if (local.isZero()) {
      fail(l.debit ? 'debit' : 'credit', __('TL karşılığı sıfır'))
      continue
    }
    const zero = Money.zero(LOCAL_CURRENCY).toDecimalString()
    out.push({
      account_id: account!.id,
      debit: l.debit ? local.toDecimalString() : zero,
      credit: l.debit ? zero : local.toDecimalString(),
      currency_code: currency,
      amount_currency: amount.toDecimalString(),
      rate,
      partner_id: partner?.id ?? null,
      partner_code: partner?.code ?? '',
      partner_name: partner?.name ?? '',
      description: l.description ?? '',
      document_type: l.documentType ?? '',
      document_no: l.documentNo ?? '',
      document_date: l.documentDate ?? '',
      cashbox_id: null,
      bank_account_id: null,
      cost_center_id: center?.id ?? null,
    })
  }
  failOn(issues)
  return out
}

export async function writeLines(
  deps: AccountingDeps,
  ctx: Ctx,
  entry: { id: string; period_id: string; posted: boolean },
  lines: readonly NewLine[]
) {
  for (const [i, l] of lines.entries())
    await deps.t.lines.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      entry_id: entry.id,
      sequence: i + 1,
      period_id: entry.period_id,
      is_posted: entry.posted ? 1 : 0,
      ...l,
    })
}

export const sums = (lines: readonly NewLine[]) => {
  const t = totals(lines)
  return { total_debit: t.debit.toDecimalString(), total_credit: t.credit.toDecimalString() }
}

/** Elle girilen ya da aktarılan taslak fişi yazar; kimliğini döner. */
export async function createDraft(
  deps: AccountingDeps,
  ctx: HandlerContext,
  head: Pick<EntryRow, 'type' | 'date' | 'description'>,
  period: PeriodRow,
  lines: readonly NewLine[]
): Promise<string> {
  const now = ctx.now().toISOString()
  const id = ctx.newId()
  await deps.t.entries.insert({
    id,
    company_id: ctx.companyId!,
    number: null,
    journal_no: null,
    ...head,
    period_id: period.id,
    status: 'draft',
    source_module: '',
    source_event: '',
    source_type: '',
    source_id: '',
    source_no: '',
    ...sums(lines),
    reversal_of_id: null,
    reversal_reason: '',
    posted_at: '',
    posted_by: null,
    approval_request_id: null,
    version: 1,
    created_at: now,
    updated_at: now,
  })
  await writeLines(deps, ctx, { id, period_id: period.id, posted: false }, lines)
  ctx.audit.resource(ENTRY_RESOURCE, id)
  return id
}

/** Modülün kendi kestiği fişi (KDV mahsubu, yıl sonu, dağıtım) yazar; `draft` onay eşiğindeki dağıtım fişidir. */
export async function writeSystemEntry(
  deps: AccountingDeps,
  ctx: HandlerContext,
  head: Pick<EntryRow, 'date' | 'type' | 'description' | 'source_type' | 'source_id' | 'source_no'>,
  period: PeriodRow,
  lines: readonly NewLine[],
  status: 'posted' | 'draft' = 'posted'
): Promise<EntryRow> {
  const posted = status === 'posted'
  const now = ctx.now().toISOString()
  const entry: EntryRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: posted ? await ctx.sequences.next(ENTRY_SEQUENCE.code, { date: head.date }) : null,
    journal_no: null,
    period_id: period.id,
    status,
    source_module: 'accounting',
    source_event: '',
    ...head,
    ...sums(lines),
    reversal_of_id: null,
    reversal_reason: '',
    posted_at: posted ? now : '',
    posted_by: posted ? (ctx.principal?.userId ?? null) : null,
    approval_request_id: null,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.entries.insert(entry)
  await writeLines(deps, ctx, { id: entry.id, period_id: period.id, posted }, lines)
  if (posted) publishPosted(ctx, entry)
  ctx.audit.resource(ENTRY_RESOURCE, entry.id, { number: { after: entry.number }, source: { after: head.description } })
  return entry
}

async function loadLocked(deps: AccountingDeps, id: string): Promise<EntryRow> {
  const r = await deps.t.entries.lockForUpdate({ id })
  if (!r) throw new NotFoundError(__('Fiş bulunamadı.'))
  return r
}

/** İç komut: base onay olayının sonucunu fişe işler (yalnızca olay tüketicisi çağırır). */
type ApprovalDecision = {
  requestId: string
  documentId: string
  decision: 'granted' | 'rejected' | 'withdrawn'
  reason?: string
}
export const ApplyEntryApproval = defineCommand<ApprovalDecision, void>('accounting.apply-entry-approval.v1')

const entryLink = (id: string) => `/accounting/entries/${id}`
function assertNotPending(r: EntryRow) {
  if (r.approval_request_id)
    throw new ConflictError(__('Fiş onay bekliyor; değiştirmek ya da silmek için önce onay talebini geri çekin.'))
}
async function notifyRequester(ctx: Ctx, r: EntryRow, title: string, body?: string) {
  if (!r.posted_by) return
  await ctx.notifications.notify([r.posted_by], {
    kind: 'accounting.entry-status',
    title,
    ...(body ? { body } : {}),
    link: entryLink(r.id),
    resource: { type: ENTRY_RESOURCE, id: r.id },
  })
}

/** Taslak açıldıktan sonra hesap pasife alınmış, cari zorunlu kılınmış ya da seçenek değişmiş olabilir. */
async function validateDraft(deps: AccountingDeps, r: EntryRow, period: PeriodRow): Promise<void> {
  const lines = await linesOf(deps, r.id)
  const costSet = (await deps.t.years.findOne({ id: period.fiscal_year_id }))!.cost_set
  const issues: InputIssue[] = []
  for (const [i, l] of lines.entries()) {
    const account = await deps.t.accounts.findOne({ id: l.account_id })
    const problem = accountIssue(account, costSet)
    if (problem) issues.push({ path: `lines.${i}.accountCode`, message: problem })
    else if (account!.requires_partner && !l.partner_id)
      issues.push({ path: `lines.${i}.partnerId`, message: __('{code} hesabı cari ister', { code: account!.code }) })
    else if (account!.requires_cost_center && !l.cost_center_id)
      issues.push({ path: `lines.${i}.costCenterId`, message: __('{code} hesabı masraf merkezi ister', { code: account!.code }) })
  }
  failOn([...issues, ...balanceIssues(lines)])
}

async function markPosted(
  deps: AccountingDeps,
  ctx: HandlerContext,
  r: EntryRow,
  version: number,
  postedBy: string | null
): Promise<void> {
  const number = await ctx.sequences.next(ENTRY_SEQUENCE.code, { date: r.date })
  const now = ctx.now().toISOString()
  const patch = {
    number,
    status: 'posted' as const,
    posted_at: now,
    posted_by: postedBy,
    approval_request_id: null,
    updated_at: now,
  }
  await deps.t.entries.updateVersioned({ id: r.id }, version, patch)
  await deps.t.lines.update({ entry_id: r.id }, { is_posted: 1 })
  publishPosted(ctx, { ...r, ...patch })
  ctx.audit.resource(ENTRY_RESOURCE, r.id, {
    status: { before: 'draft', after: 'posted' },
    number: { after: number },
  })
}

export function publishPosted(ctx: HandlerContext, r: EntryRow) {
  ctx.publish(EntryPostedV1, {
    entryId: r.id,
    entryNo: r.number!,
    date: r.date,
    type: r.type,
    total: r.total_debit,
    reversalOfId: r.reversal_of_id,
    source: r.source_module ? { module: r.source_module, type: r.source_type, id: r.source_id } : null,
  })
}

/**
 * Ters fişi kesinleşmiş olarak yazar ve asıl fişi "ters kaydedildi" yapar. `event`: ters kaydı doğuran iptal
 * olayı; elle ters kayıtta verilmez.
 */
export async function writeReversal(
  deps: AccountingDeps,
  ctx: HandlerContext,
  r: EntryRow,
  input: {
    readonly version: number
    readonly date: string
    readonly period: PeriodRow
    readonly reason: string
    readonly event?: string
    readonly postedBy?: string | null
  }
): Promise<EntryRow> {
  const { date, period, reason } = input
  const now = ctx.now().toISOString()
  const number = await ctx.sequences.next(ENTRY_SEQUENCE.code, { date })
  const reversal: EntryRow = {
    ...r,
    id: ctx.newId(),
    number,
    journal_no: null,
    date,
    period_id: period.id,
    description: sourceText('{number} ters kaydı: {reason}', { number: r.number, reason }),
    status: 'posted',
    source_event: input.event ?? r.source_event,
    total_debit: r.total_credit,
    total_credit: r.total_debit,
    reversal_of_id: r.id,
    reversal_reason: reason,
    posted_at: now,
    posted_by: input.postedBy ?? ctx.principal?.userId ?? null,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.entries.updateVersioned({ id: r.id }, input.version, { status: 'reversed', updated_at: now })
  await deps.t.entries.insert(reversal)
  for (const l of await linesOf(deps, r.id))
    await deps.t.lines.insert({
      ...l,
      id: ctx.newId(),
      entry_id: reversal.id,
      period_id: period.id,
      debit: l.credit,
      credit: l.debit,
    })
  publishPosted(ctx, reversal)
  ctx.audit.resource(ENTRY_RESOURCE, r.id, {
    status: { before: 'posted', after: 'reversed' },
    reversal: { after: number },
    reason: { after: reason },
  })
  return reversal
}

// --- İşleyiciler --------------------------------------------------------------------------------

export function entryHandlers(deps: AccountingDeps) {
  const list: QueryHandlerRegistration<{ status?: EntryStatus; reversalsOnly?: boolean }, JournalEntryDto[]> = {
    query: ListJournalEntries,
    access: READ,
    validate: validator((r) => {
      const status = (r.text('status') || undefined) as EntryStatus | undefined
      if (status && !['draft', 'posted', 'reversed'].includes(status))
        r.issues.push({ path: 'status', message: __('geçersiz') })
      return { reversalsOnly: r.bool('reversalsOnly') ?? false, ...(status ? { status } : {}) }
    }),
    async handle(input) {
      const rows = await deps.t.entries.find(input.status ? { status: input.status } : {}, {
        orderBy: [
          ['date', 'desc'],
          ['created_at', 'desc'],
        ],
      })
      const kept = input.reversalsOnly ? rows.filter((r) => r.reversal_of_id) : rows
      const numbers = new Map<string, string>()
      if (kept.some((r) => r.reversal_of_id))
        for (const r of await deps.t.entries.find({ status: 'reversed' })) numbers.set(r.id, r.number ?? '')
      return kept.map((r) => toEntry(r, numbers))
    },
  }
  const page: QueryHandlerRegistration<{ status?: EntryStatus; reversalsOnly?: boolean; grid: PageRequest }, PageResult<JournalEntryDto>> = {
    query: PageJournalEntries,
    access: READ,
    validate: validator((r) => {
      const status = (r.text('status') || undefined) as EntryStatus | undefined
      if (status && !['draft', 'posted', 'reversed'].includes(status)) r.issues.push({ path: 'status', message: __('geçersiz') })
      return { reversalsOnly: r.bool('reversalsOnly') ?? false, ...(status ? { status } : {}), grid: readPageRequest(r) }
    }),
    async handle({ status, reversalsOnly, grid }, ctx) {
      const found = await tablePage<EntryRow>(
        deps.t.entries,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(ENTRY_RESOURCE) } }], open: [{ status: 'draft' }] },
          where: { ...(status ? { status } : {}), ...(reversalsOnly ? { reversal_of_id: { not: null } } : {}) },
          orderBy: [
            ['date', 'desc'],
            ['created_at', 'desc'],
          ],
        },
        grid,
        { number: 'number', source: 'source_no', description: 'description' }
      )
      const originals = await deps.t.entries.select({ where: { id: { in: found.rows.flatMap((r) => r.reversal_of_id ?? []) } } })
      const numbers = new Map(originals.map((r) => [r.id, r.number ?? '']))
      return { ...found, rows: found.rows.map((r) => toEntry(r, numbers)) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, JournalEntryDetailDto> = {
    query: GetJournalEntry,
    access: READ,
    validate: validator(readId),
    handle: ({ id }) => entryDetail(deps, id),
  }
  const bySource: QueryHandlerRegistration<SourceRefDto, JournalEntryDetailDto[]> = {
    query: GetEntriesBySource,
    access: READ,
    validate: validator((r) => ({
      module: r.text('module', { required: true, max: 60 }) ?? '',
      type: r.text('type', { required: true, max: 60 }) ?? '',
      id: r.text('id', { required: true, pattern: ID }) ?? '',
    })),
    async handle(input) {
      const rows = await deps.t.entries.find(
        { source_module: input.module, source_type: input.type, source_id: input.id },
        {
          orderBy: [
            ['created_at', 'asc'],
            ['number', 'asc'],
          ],
        }
      )
      return Promise.all(rows.map((row) => entryDetail(deps, row.id)))
    },
  }
  const lookups: QueryHandlerRegistration<
    Record<string, never>,
    {
      accounts: ReadonlyArray<{ code: string; name: string }>
      partners: ReadonlyArray<{ id: string; code: string; name: string }>
      costCenters: ReadonlyArray<{ id: string; code: string; name: string }>
      currencies: readonly string[]
    }
  > = {
    query: GetEntryLookups,
    access: CREATE,
    async handle() {
      const accounts = await deps.t.accounts.find({ is_postable: 1, is_active: 1 }, { orderBy: [['code', 'asc']] })
      return {
        accounts: accounts.map((a) => ({ code: a.code, name: a.name })),
        partners: await deps.partners.list(),
        costCenters: (await deps.t.costCenters.find({ is_active: 1 }, { orderBy: [['code', 'asc']] })).map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
        })),
        currencies: await deps.refs.currencies(),
      }
    },
  }

  const create: CommandHandlerRegistration<JournalEntryInput, JournalEntryDetailDto> = {
    command: CreateJournalEntry,
    access: CREATE,
    validate: validator(readEntry),
    async handle(input, ctx) {
      const date = input.date ?? today(ctx)
      const period = await requirePeriod(deps, ctx, date)
      const lines = await resolveLines(deps, date, period, input.lines)
      return entryDetail(deps, await createDraft(deps, ctx, { type: input.type, date, description: input.description ?? '' }, period, lines))
    },
  }
  const update: CommandHandlerRegistration<JournalEntryInput & Ref, JournalEntryDetailDto> = {
    command: UpdateJournalEntry,
    access: CREATE,
    validate: validator((r, input) => ({ ...readEntry(r, input), ...readRef(r) })),
    async handle(input, ctx) {
      const r = await loadLocked(deps, input.id)
      if (r.status !== 'draft') throw new ConflictError(__('Kesinleşmiş fiş değiştirilemez; ters kaydedip yeniden girin.'))
      assertNotPending(r)
      const date = input.date ?? r.date
      const period = await requirePeriod(deps, ctx, date)
      const lines = await resolveLines(deps, date, period, input.lines)
      await deps.t.entries.updateVersioned({ id: r.id }, input.version, {
        date,
        period_id: period.id,
        type: input.type,
        description: input.description ?? '',
        ...sums(lines),
        updated_at: ctx.now().toISOString(),
      })
      await deps.t.lines.delete({ entry_id: r.id })
      await writeLines(deps, ctx, { id: r.id, period_id: period.id, posted: false }, lines)
      ctx.audit.resource(ENTRY_RESOURCE, r.id)
      return entryDetail(deps, r.id)
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteJournalEntry,
    access: CREATE,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const r = await loadLocked(deps, id)
      if (r.status !== 'draft') throw new ConflictError(__('Kesinleşmiş fiş silinemez; ters kaydedin.'))
      assertNotPending(r)
      await deps.t.lines.delete({ entry_id: id })
      await deps.t.entries.delete({ id })
      ctx.audit.resource(ENTRY_RESOURCE, id, { status: { before: 'draft' } })
    },
  }
  const post: CommandHandlerRegistration<Ref, JournalEntryDetailDto> = {
    command: PostJournalEntry,
    access: { permission: 'accounting.entry.post' },
    validate: validator(readRef),
    async handle(input, ctx) {
      const r = await loadLocked(deps, input.id)
      if (r.status !== 'draft') throw new ConflictError(__('Yalnızca taslak fiş kesinleştirilebilir.'))
      assertNotPending(r)
      const period = await requirePeriod(deps, ctx, r.date)
      if (r.type === 'opening' && (await activeOpening(deps, period.fiscal_year_id))?.source_module)
        throw new DomainError(__('Bu yılın açılış fişi yıl sonu kapanışıyla oluştu; ikinci açılış bakiyeleri çoğaltır.'))
      await validateDraft(deps, r, period)
      const userId = ctx.principal?.userId ?? null
      const { approvalThreshold: threshold } = await loadSettings(deps)
      // Sistem işlemleri onaysız geçer; onay talebini yalnızca kullanıcı açabilir.
      if (!userId || !threshold || local(r.total_debit).compare(local(threshold)) < 0) {
        await markPosted(deps, ctx, r, input.version, userId)
        return entryDetail(deps, r.id)
      }
      const opened = await deps.approvals.request({
        documentType: APPROVAL_ENTRY,
        documentId: r.id,
        documentNo: sourceText('Yevmiye fişi taslağı'),
        title: sourceText('Yevmiye fişi: {date} · {total_debit} {LOCAL_CURRENCY}', { date: r.description || r.date, total_debit: r.total_debit, LOCAL_CURRENCY }),
        amount: r.total_debit,
        currency: LOCAL_CURRENCY,
        link: entryLink(r.id),
      })
      if (!opened)
        throw new DomainError(
          __('Bu fiş {threshold} {LOCAL_CURRENCY} onay eşiğinde ama uygun onay kuralı yok; onay kurallarına "{APPROVAL_ENTRY}" belge türüyle bir kural ekleyin.', { threshold, LOCAL_CURRENCY, APPROVAL_ENTRY })
        )
      await deps.t.entries.updateVersioned({ id: r.id }, input.version, {
        approval_request_id: opened.id,
        posted_by: userId,
        updated_at: ctx.now().toISOString(),
      })
      await ctx.activity.note(ENTRY_RESOURCE, r.id, sourceText('Fiş onaya gönderildi ({no}).', { no: opened.no }))
      ctx.audit.resource(ENTRY_RESOURCE, r.id, { approval: { after: opened.no } })
      return entryDetail(deps, r.id)
    },
  }
  const applyApproval: CommandHandlerRegistration<ApprovalDecision, void> = {
    command: ApplyEntryApproval,
    access: { permission: 'accounting.entry.record' },
    async handle(input, ctx) {
      const r = await deps.t.entries.lockForUpdate({ id: input.documentId })
      if (!r || r.status !== 'draft' || r.approval_request_id !== input.requestId) return
      const backToDraft = async (note: string, title?: string, body?: string) => {
        await deps.t.entries.updateVersioned({ id: r.id }, r.version, {
          approval_request_id: null,
          posted_by: null,
          updated_at: ctx.now().toISOString(),
        })
        await ctx.activity.note(ENTRY_RESOURCE, r.id, note)
        if (title) await notifyRequester(ctx, r, title, body)
      }
      const reason = input.reason ?? ''
      if (input.decision === 'withdrawn')
        return backToDraft(sourceText('Onay talebi geri çekildi; fiş taslağa döndü. {reason}', { reason }).trim())
      if (input.decision === 'rejected')
        return backToDraft(sourceText('Onay reddedildi: {reason}', { reason }), sourceText('Yevmiye fişi onayı reddedildi'), reason)
      try {
        // Yumuşak kilit engel değildir: onaya gönderenin izni gönderirken denetlenmiştir.
        const period = await findPeriod(deps, r.date)
        const closed = eventPeriodIssue(r.date, period, '')
        if (closed) throw new DomainError(`${closed}.`)
        await validateDraft(deps, r, period!)
      } catch (error) {
        if (!(error instanceof DomainError || error instanceof ValidationError)) throw error
        const message =
          error instanceof ValidationError ? error.issues.map((i) => i.message).join('; ') : error.message
        return backToDraft(sourceText('Onaylandı ama kesinleşmedi: {message}', { message }), sourceText('Yevmiye fişi kesinleştirilemedi'), message)
      }
      await markPosted(deps, ctx, r, r.version, r.posted_by)
      await notifyRequester(ctx, r, sourceText('Yevmiye fişi onaylandı ve kesinleşti'))
    },
  }
  const reverse: CommandHandlerRegistration<Ref & { reason: string; date?: string }, JournalEntryDetailDto> = {
    command: ReverseJournalEntry,
    access: { permission: 'accounting.entry.reverse' },
    validate: validator((r) => {
      const date = r.text('date', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      return {
        ...readRef(r),
        reason: r.text('reason', { required: true, max: 500 }) ?? '',
        ...(date ? { date } : {}),
      }
    }),
    async handle(input, ctx) {
      const r = await loadLocked(deps, input.id)
      if (r.status === 'reversed') throw new ConflictError(__('Fiş zaten ters kaydedilmiş.'))
      if (r.status !== 'posted') throw new ConflictError(__('Yalnızca kesinleşmiş fiş ters kaydedilebilir.'))
      if (r.reversal_of_id) throw new DomainError(__('Ters kayıt fişi yeniden ters kaydedilemez; doğru kaydı yeni fişle girin.'))
      if (r.source_module === 'accounting' && r.source_type.startsWith('year_'))
        throw new DomainError(__('Yıl sonu fişi Dönem › Yıl sonu kapanışı ekranından geri alınır; ters fişi orada oluşur.'))
      if (r.source_module === 'accounting' && r.source_type === 'vat_offset')
        throw new DomainError(__('KDV mahsubu fişi Vergi › KDV mahsubu ekranından iptal edilir; ters fişi orada oluşur.'))
      // Dağıtım fişi buradan ters kaydedilir; ayı şablonda yeniden açılır.
      if (r.source_module && !(r.source_module === 'accounting' && r.source_type === 'recurring'))
        throw new DomainError(__('Bu fiş {source_no} üretildi; kaynak belgeyi iptal edin, ters fiş kendiliğinden oluşur.', { source_no: r.source_no || 'bir belgeden' }))
      const date = input.date ?? (today(ctx) > r.date ? today(ctx) : r.date)
      if (date < r.date) failOn([{ path: 'date', message: __('ters kayıt asıl fişten önce olamaz') }])
      const period = await requirePeriod(deps, ctx, date)
      const reversal = await writeReversal(deps, ctx, r, { version: input.version, date, period, reason: input.reason })
      return entryDetail(deps, reversal.id)
    },
  }
  return { queries: [list, page, get, bySource, lookups], commands: [create, update, remove, post, reverse, applyApproval] }
}
