/**
 * Tahsilat ve ödeme (Modül Kitapçığı finance, "Durum makinesi" ve iş kuralları 7, 8, 13, 14):
 * taslak → kesinleşmiş → iptal. Kesinleşmede numara alınır, kasa/banka defterine ve cari harekete
 * yazılır, tutar faturalara dağıtılır, `finance.payment-posted.v1` yayımlanır. İptal kapatmaları
 * geri alır ve iki deftere ters kayıt yazar.
 */
import { ConflictError, DomainError, Money, NotFoundError, ValidationError, __, sourceText, translated } from '@atlas/kernel'
import {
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
  CanPostOnDate,
  CancelPayment,
  CreatePayment,
  DeletePayment,
  ExportPayments,
  GetPayment,
  ListPaymentPartners,
  ListPayments,
  PaymentCancelledV1,
  PaymentPostedV1,
  PostPayment,
  RegisterPayment,
  UpdatePayment,
  PagePayments,
  type InvoiceSourceDto,
  type PaymentAllocationInput,
  type PaymentDetailDto,
  type PaymentDto,
  type PaymentFilter,
  type PaymentInput,
  type RegisterPaymentInput,
} from '../contracts/index.ts'
import {
  PAYMENT_METHODS,
  matchSlices,
  methodOf,
  paymentLedger,
  type DocumentStatus,
  type PaymentDirection,
  type PaymentMethod,
  type SliceMatch,
} from '../domain/settlement.ts'
import { accountNames, addMove, findAccount, hiddenCashboxes, requireCancelDates, reversalDate, accountSearch } from './accounts.ts'
import { PAYMENT_RESOURCE, PAYMENT_SEQUENCES, today, type FinanceDeps } from './deps.ts'
import { failOn, localAmount, readAmount, readDate, readId, readRef, validator, type Ref } from './documents.ts'
import { partnerNames, readSource, partnerSearch } from './invoices.ts'
import { ZERO, type LedgerRow, type PaymentRow } from './rows.ts'
import {
  applyMatches,
  heldInvoices,
  reverseEntry,
  openItems,
  settleFifo,
  settlementsOf,
  toOpenItems,
  type OpenItem,
} from './settlement.ts'
import { loadSettings } from './settings.ts'
import { releaseBankLines } from './bank-release.ts'

type Ctx = Omit<HandlerContext, 'publish'>
const LABEL: Record<PaymentDirection, string> = translated({ in: 'Tahsilat', out: 'Ödeme' })
const STATUS: Record<DocumentStatus, string> = translated({ draft: 'Taslak', posted: 'Kesinleşti', cancelled: 'İptal' })
const METHOD: Record<PaymentMethod, string> = translated({ cash: 'Nakit', bank: 'Banka', credit_card: 'Kredi kartı / POS' })
const READ = { permission: 'finance.payment.read' } as const
const CREATE = { permission: 'finance.payment.create' } as const
const POST = { permission: 'finance.payment.post' } as const

const accountOf = (r: PaymentRow) => ({ cashboxId: r.cashbox_id, bankAccountId: r.bank_account_id })

// --- Okuma --------------------------------------------------------------------------------------

function toPayment(
  r: PaymentRow,
  partners: Awaited<ReturnType<typeof partnerNames>>,
  name: Awaited<ReturnType<typeof accountNames>>
): PaymentDto {
  const p = partners.get(r.partner_id)
  return {
    id: r.id,
    number: r.number ?? '',
    direction: r.direction,
    status: r.status,
    partnerId: r.partner_id,
    partnerCode: p?.code ?? '',
    partnerName: p?.name ?? '',
    date: r.date,
    method: r.method,
    cashboxId: r.cashbox_id,
    bankAccountId: r.bank_account_id,
    accountName: name(accountOf(r)),
    currencyCode: r.currency_code,
    rate: r.rate,
    amount: r.amount,
    amountLocal: r.amount_local,
    residual: r.residual,
    isAdvance: r.is_advance === 1,
    reference: r.reference,
    notes: r.notes,
    source: r.source_type ? { module: r.source_module, type: r.source_type, id: r.source_id } : null,
    cancelReason: r.cancel_reason,
    version: r.version,
  }
}

/** Kayıt kuralı: görünmeyen kasanın tahsilat/ödemesi bulunamadı sayılır. */
async function load(deps: FinanceDeps, ctx: Ctx, id: string, lock = false): Promise<PaymentRow> {
  const r = lock ? await deps.t.payments.lockForUpdate({ id }) : await deps.t.payments.findOne({ id })
  if (!r || (r.cashbox_id && (await hiddenCashboxes(deps, ctx)).has(r.cashbox_id)))
    throw new NotFoundError(__('Tahsilat/ödeme bulunamadı.'))
  return r
}

/** Tahsilat carinin borç (fatura) kalemlerini, ödeme alacak kalemlerini kapatır. */
async function candidatesFor(
  deps: FinanceDeps,
  p: Pick<PaymentRow, 'partner_id' | 'direction' | 'currency_code'>
): Promise<OpenItem[]> {
  return (await openItems(deps, p.partner_id)).filter(
    (i) =>
      i.entry.doc_type === 'invoice' &&
      i.side === (p.direction === 'in' ? 'debit' : 'credit') &&
      i.entry.currency_code === p.currency_code
  )
}

async function detail(deps: FinanceDeps, r: PaymentRow): Promise<PaymentDetailDto> {
  const [partners, name] = await Promise.all([partnerNames(deps), accountNames(deps)])
  const draft = r.status === 'draft'
  const allocations = draft ? await deps.t.allocations.find({ payment_id: r.id }) : []
  return {
    ...toPayment(r, partners, name),
    allocations: allocations.map((a) => ({
      invoiceId: a.invoice_id,
      installmentId: a.installment_id,
      amount: a.amount,
    })),
    candidates: draft ? await toOpenItems(deps, await candidatesFor(deps, r)) : [],
    settlements: await settlementsOf(deps, 'payment', r.id),
  }
}
const reload = async (deps: FinanceDeps, id: string) => detail(deps, (await deps.t.payments.findOne({ id }))!)

// --- Girdi --------------------------------------------------------------------------------------

function readPayment(r: InputReader, input: unknown): PaymentInput {
  const out: Record<string, unknown> = {
    partnerId: r.text('partnerId', { required: true, pattern: ID }) ?? '',
    amount: readAmount(r, 'amount'),
  }
  const put = (key: string, value: unknown) => {
    if (value !== undefined) out[key] = value
  }
  const method = r.text('method') || undefined
  if (method && !PAYMENT_METHODS.includes(method as PaymentMethod))
    r.issues.push({ path: 'method', message: __('desteklenmeyen ödeme yöntemi') })
  put('method', method)
  put('date', readDate(r, 'date'))
  put('cashboxId', readId(r, 'cashboxId'))
  put('bankAccountId', readId(r, 'bankAccountId'))
  put('isAdvance', r.bool('isAdvance'))
  put('reference', r.text('reference', { max: 80 }))
  put('notes', r.text('notes', { max: 2000 }))
  const raw = (input as { allocations?: unknown } | null)?.allocations
  if (raw !== undefined && raw !== null) {
    if (!Array.isArray(raw) || raw.length > 500) r.issues.push({ path: 'allocations', message: __('liste olmalı') })
    else
      out.allocations = raw.map((item, i) => {
        const a = new InputReader(item)
        const installmentId = readId(a, 'installmentId')
        const value = {
          invoiceId: a.text('invoiceId', { required: true, pattern: ID }) ?? '',
          ...(installmentId ? { installmentId } : {}),
          amount: readAmount(a, 'amount'),
        }
        r.absorb(`allocations.${i}`, a)
        return value
      })
  }
  return out as unknown as PaymentInput
}

function readDirection(r: InputReader): PaymentDirection {
  const d = r.text('direction', { required: true })
  if (d && d !== 'in' && d !== 'out') r.issues.push({ path: 'direction', message: __('in veya out') })
  return d as PaymentDirection
}

// --- Dağıtım ------------------------------------------------------------------------------------

type Planned = Omit<PaymentAllocationInput, 'installmentId'> & { readonly installmentId?: string | null | undefined }

/**
 * Dağıtım planını açık kalemlerle eşleştirir. Aynı kaleme birden çok satır gelebilir; her satır
 * kalemlerin o ana kadarki kalanından düşer. Toplam, tahsilat/ödeme tutarını aşamaz.
 */
function planMatches(
  candidates: readonly OpenItem[],
  own: { readonly entryId: string; readonly amount: Money; readonly direction: PaymentDirection },
  planned: readonly Planned[],
  held: ReadonlySet<string>
): { matches: SliceMatch[]; issues: InputIssue[] } {
  const issues: InputIssue[] = []
  const matches: SliceMatch[] = []
  const currency = own.amount.currency
  const key = (i: OpenItem) => `${i.entryId}|${i.installmentId ?? ''}`
  const left = new Map(candidates.map((i) => [key(i), i.residual]))
  let remaining = own.amount
  planned.forEach((a, index) => {
    const path = `allocations.${index}`
    const amount = Money.parse(a.amount, currency)
    if (amount.isZero()) return issues.push({ path: `${path}.amount`, message: __('sıfırdan büyük olmalı') })
    if (held.has(a.invoiceId)) return issues.push({ path: `${path}.amount`, message: __('faturanın ödemesi durdurulmuş') })
    const items = candidates
      .filter((i) => i.entry.doc_id === a.invoiceId && (!a.installmentId || i.installmentId === a.installmentId))
      .map((i) => ({ ...i, residual: left.get(key(i))! }))
    if (!items.length)
      return issues.push({ path: `${path}.invoiceId`, message: __('bu cari ve para biriminde açık fatura kalemi değil') })
    if (amount.compare(remaining) > 0)
      return issues.push({ path: `${path}.amount`, message: __('dağıtım toplamı tutarı aşıyor') })
    const slice = {
      entryId: own.entryId,
      installmentId: null,
      date: '',
      dueDate: '',
      docNo: '',
      residual: amount,
    }
    const found = own.direction === 'in' ? matchSlices(items, [slice]) : matchSlices([slice], items)
    const total = found.reduce((s, m) => s.add(m.amount), Money.zero(currency))
    if (total.compare(amount) < 0)
      return issues.push({ path: `${path}.amount`, message: __('açık tutarı aşıyor ({toDecimalString})', { toDecimalString: total.toDecimalString() }) })
    for (const m of found) {
      const item = own.direction === 'in' ? m.debit : m.credit
      const k = `${item.entryId}|${item.installmentId ?? ''}`
      left.set(k, left.get(k)!.subtract(m.amount))
    }
    remaining = remaining.subtract(amount)
    matches.push(...found)
    return undefined
  })
  return { matches, issues }
}

// --- Taslak -------------------------------------------------------------------------------------

async function resolve(deps: FinanceDeps, ctx: Ctx, direction: PaymentDirection, input: PaymentInput) {
  const issues: InputIssue[] = []
  if (!(await deps.partners.get(input.partnerId))) issues.push({ path: 'partnerId', message: __('cari bulunamadı') })
  const account =
    !!input.cashboxId === !!input.bankAccountId
      ? undefined
      : await findAccount(deps, ctx, { cashboxId: input.cashboxId, bankAccountId: input.bankAccountId })
  const method = account && methodOf(account, direction)
  if (!account) issues.push({ path: 'account', message: __('bir kasa ya da banka hesabı seçin') })
  else if (!account.isActive) issues.push({ path: 'account', message: __('pasif hesap seçilemez') })
  else if (!method)
    issues.push({
      path: 'account',
      message:
        direction === 'in'
          ? __('tahsilat kredi kartı veya kredi hesabına yazılamaz')
          : __('ödeme kredi hesabından yapılamaz'),
    })
  else if (input.method && input.method !== method)
    issues.push({ path: 'method', message: __('ödeme yöntemi seçilen hesapla uyuşmuyor') })
  if (input.isAdvance && input.allocations?.length)
    issues.push({ path: 'isAdvance', message: __('avans kaydı faturaya dağıtılamaz') })
  failOn(issues)
  const amount = Money.parse(input.amount, account!.currency)
  if (amount.isZero()) failOn([{ path: 'amount', message: __('sıfırdan büyük olmalı') }])
  const date = input.date ?? today(ctx)
  const { rate, local } = await localAmount(deps, amount, date)
  const values = {
    partner_id: input.partnerId,
    date,
    method: method!,
    cashbox_id: input.cashboxId ?? null,
    bank_account_id: input.bankAccountId ?? null,
    currency_code: amount.currency,
    rate,
    amount: amount.toDecimalString(),
    amount_local: local,
    is_advance: input.isAdvance ? 1 : 0,
    reference: input.reference ?? '',
    notes: input.notes ?? '',
  }
  if (input.allocations?.length) {
    const candidates = await candidatesFor(deps, { ...values, direction })
    failOn(planMatches(candidates, { entryId: '', amount, direction }, input.allocations, await heldInvoices(deps, input.partnerId)).issues)
  }
  return values
}

async function writeAllocations(deps: FinanceDeps, ctx: Ctx, paymentId: string, input: PaymentInput) {
  await deps.t.allocations.delete({ payment_id: paymentId })
  for (const a of input.allocations ?? [])
    await deps.t.allocations.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      payment_id: paymentId,
      invoice_id: a.invoiceId,
      installment_id: a.installmentId ?? null,
      amount: a.amount,
    })
}

async function createDraft(
  deps: FinanceDeps,
  ctx: Ctx,
  direction: PaymentDirection,
  input: PaymentInput,
  options: { source?: InvoiceSourceDto | undefined; idempotencyKey?: string | undefined } = {}
): Promise<string> {
  const values = await resolve(deps, ctx, direction, input)
  const now = ctx.now().toISOString()
  const id = ctx.newId()
  await deps.t.payments.insert({
    id,
    company_id: ctx.companyId!,
    number: null,
    direction,
    status: 'draft',
    ...values,
    residual: '0.00',
    source_module: options.source?.module ?? '',
    source_type: options.source?.type ?? '',
    source_id: options.source?.id ?? '',
    idempotency_key: options.idempotencyKey ?? null,
    cancel_reason: '',
    posted_at: '',
    posted_by: null,
    cancelled_at: '',
    version: 1,
    created_at: now,
    updated_at: now,
  })
  await writeAllocations(deps, ctx, id, input)
  ctx.audit.resource(PAYMENT_RESOURCE, id)
  return id
}

// --- Kesinleştirme ve iptal ---------------------------------------------------------------------

async function postPayment(deps: FinanceDeps, ctx: HandlerContext, r: PaymentRow, version: number): Promise<void> {
  if (r.status !== 'draft') throw new ConflictError(__('Yalnızca taslak kayıt kesinleştirilebilir.'))
  await ctx.extensions.require(CanPostOnDate, { date: r.date, documentType: 'payment', documentId: r.id })
  const account = await findAccount(deps, ctx, accountOf(r), true)
  if (!account) throw new NotFoundError(__('Kasa veya banka hesabı bulunamadı.'))
  if (!account.isActive) throw new DomainError(__('{name} hesabı pasif; kayıt kesinleştirilemez.', { name: account.name }))
  const amount = Money.parse(r.amount, r.currency_code)
  const now = ctx.now().toISOString()
  const number = await ctx.sequences.next(PAYMENT_SEQUENCES[r.direction].code, { date: r.date })
  const label = `${LABEL[r.direction]} ${number}`
  await deps.t.payments.updateVersioned({ id: r.id }, version, {
    number,
    status: 'posted',
    residual: r.amount,
    posted_at: now,
    posted_by: ctx.principal?.userId ?? null,
    updated_at: now,
  })
  const partner = (await deps.partners.get(r.partner_id))?.name ?? ''
  await addMove(deps, ctx, account, {
    direction: r.direction,
    amount,
    local: r.amount_local,
    date: r.date,
    docType: 'payment',
    docId: r.id,
    docNo: number,
    description: partner ? `${label}: ${partner}` : label,
  })
  const entry: LedgerRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    partner_id: r.partner_id,
    date: r.date,
    due_date: r.date,
    doc_type: 'payment',
    doc_id: r.id,
    doc_no: number,
    description: `${label} · ${account.name}${r.reference ? ` (${r.reference})` : ''}`,
    ...paymentLedger(r.direction, r.amount_local),
    currency_code: r.currency_code,
    amount_currency: r.amount,
    rate: r.rate,
    residual: r.amount,
    is_opening: 0,
    instrument_id: null,
    created_at: now,
  }
  await deps.t.ledger.insert(entry)

  // İş kuralı 8: verilen dağıtım uygulanır, kalanı avanstır; dağıtım yoksa FIFO (ayar ve avans dışında).
  const planned = await deps.t.allocations.find({ payment_id: r.id })
  if (planned.length) {
    const { matches, issues } = planMatches(
      await candidatesFor(deps, r),
      { entryId: entry.id, amount, direction: r.direction },
      planned.map((a) => ({ invoiceId: a.invoice_id, installmentId: a.installment_id, amount: a.amount })),
      await heldInvoices(deps, r.partner_id)
    )
    if (issues.length)
      throw new ValidationError(
        __('Dağıtılan faturaların açık tutarı taslaktan sonra değişmiş ya da ödemesi durdurulmuş; dağıtımı güncelleyin.'),
        issues
      )
    await applyMatches(deps, ctx, matches, false)
  } else if (r.is_advance !== 1 && (await loadSettings(deps)).autoReconcile) {
    await settleFifo(deps, ctx, entry)
  }

  const settled = await settlementsOf(deps, 'payment', r.id)
  const residual = (await deps.t.payments.findOne({ id: r.id }))!.residual
  ctx.publish(PaymentPostedV1, {
    paymentId: r.id,
    paymentNo: number,
    direction: r.direction,
    method: r.method,
    partnerId: r.partner_id,
    date: r.date,
    cashboxId: r.cashbox_id,
    bankAccountId: r.bank_account_id,
    bankAccountType: account.kind === 'bank' ? account.type : '',
    currencyCode: r.currency_code,
    rate: r.rate,
    amount: r.amount,
    amountLocal: r.amount_local,
    advance: residual,
    allocations: settled.map((s) => {
      const invoice = r.direction === 'in' ? s.debit : s.credit
      return { invoiceId: invoice.docId, invoiceNo: invoice.docNo, amount: s.amount, fxDiff: s.fxDiff }
    }),
  })
  ctx.audit.resource(PAYMENT_RESOURCE, r.id, {
    status: { before: r.status, after: 'posted' },
    number: { after: number },
  })
  await ctx.activity.note(PAYMENT_RESOURCE, r.id, sourceText('{direction} kesinleşti: {number}.', { direction: LABEL[r.direction], number }))
}

/** Kaydı açar ve hemen kesinleştirir; aynı anahtarla ikinci çağrı ilk kaydı döner. İzni çağıran denetler. */
export async function registerPayment(deps: FinanceDeps, ctx: HandlerContext, input: RegisterPaymentInput): Promise<PaymentDetailDto> {
  const existing = input.idempotencyKey ? await deps.t.payments.findOne({ idempotency_key: input.idempotencyKey }) : undefined
  if (existing) {
    if (existing.direction !== input.direction || existing.partner_id !== input.partnerId)
      throw new ConflictError(__('Bu idempotency anahtarı başka bir kayıt için kullanılmış.'))
    return detail(deps, existing)
  }
  const id = await createDraft(deps, ctx, input.direction, input, input)
  await postPayment(deps, ctx, (await deps.t.payments.findOne({ id }))!, 1)
  return reload(deps, id)
}

async function cancelPayment(deps: FinanceDeps, ctx: HandlerContext, r: PaymentRow, input: Ref & { reason: string }) {
  if (r.status !== 'posted') throw new ConflictError(__('Yalnızca kesinleşmiş kayıt iptal edilebilir.'))
  await requireCancelDates(ctx, { date: r.date, type: 'payment', id: r.id })
  const entry = await deps.t.ledger.findOne({ doc_type: 'payment', doc_id: r.id })
  const account = await findAccount(deps, ctx, accountOf(r), true)
  if (!entry || !account) throw new NotFoundError(__('Kaydın cari veya kasa/banka hareketi bulunamadı.'))
  const now = ctx.now().toISOString()
  const number = r.number ?? ''
  const date = reversalDate(ctx, r.date)
  const label = `${LABEL[r.direction]} ${number} iptali`
  await deps.t.payments.updateVersioned({ id: r.id }, input.version, {
    status: 'cancelled',
    cancel_reason: input.reason,
    cancelled_at: now,
    updated_at: now,
  })
  // İş kuralı 7: hareketler silinmez; ters kayıt yazılır ve iki hareket kapanır.
  await reverseEntry(deps, ctx, entry, { doc_type: 'payment_cancel', date, description: `${label}: ${input.reason}` })
  await deps.t.payments.update({ id: r.id }, { residual: '0.00' })
  await addMove(deps, ctx, account, {
    direction: r.direction === 'in' ? 'out' : 'in',
    amount: Money.parse(r.amount, r.currency_code),
    local: r.amount_local,
    date,
    docType: 'payment_cancel',
    docId: r.id,
    docNo: number,
    description: `${label}: ${input.reason}`,
  })
  await releaseBankLines(deps, ctx, r.id)
  ctx.publish(PaymentCancelledV1, {
    paymentId: r.id,
    paymentNo: number,
    direction: r.direction,
    partnerId: r.partner_id,
    date,
    reason: input.reason,
  })
  ctx.audit.resource(PAYMENT_RESOURCE, r.id, {
    status: { before: r.status, after: 'cancelled' },
    reason: { after: input.reason },
  })
}

// --- Sorgular -----------------------------------------------------------------------------------

/** Dağıtılmamış tutarı kalmayan ödeme; tutar para biriminin basamağıyla yazılır */

async function listOf(deps: FinanceDeps, ctx: Ctx, input: PaymentFilter): Promise<PaymentDto[]> {
  const [rows, partners, name, hidden] = await Promise.all([
    deps.t.payments.find(
      {
        direction: input.direction,
        ...(input.partnerId ? { partner_id: input.partnerId } : {}),
        ...(input.status ? { status: input.status } : {}),
      },
      {
        orderBy: [
          ['date', 'desc'],
          ['created_at', 'desc'],
        ],
      }
    ),
    partnerNames(deps),
    accountNames(deps),
    hiddenCashboxes(deps, ctx),
  ])
  return rows
    .filter((r) => !hidden.has(r.cashbox_id ?? ''))
    .filter((r) => !input.open || Number(r.residual) > 0)
    .map((r) => toPayment(r, partners, name))
}

type Table = { columns: Array<{ key: string; label: string }>; rows: Array<Record<string, string>> }

export function paymentQueryHandlers(deps: FinanceDeps) {
  const filter = validator((r) => {
    const status = (r.text('status') || undefined) as DocumentStatus | undefined
    if (status && !(status in STATUS)) r.issues.push({ path: 'status', message: __('geçersiz') })
    const partnerId = readId(r, 'partnerId')
    return {
      direction: readDirection(r),
      open: r.bool('open') ?? false,
      ...(status ? { status } : {}),
      ...(partnerId ? { partnerId } : {}),
    }
  })
  const list: QueryHandlerRegistration<PaymentFilter, PaymentDto[]> = {
    query: ListPayments,
    access: READ,
    validate: filter,
    handle: (input, ctx) => listOf(deps, ctx, input),
  }
  const page: QueryHandlerRegistration<PaymentFilter & { grid: PageRequest }, PageResult<PaymentDto>> = {
    query: PagePayments,
    access: READ,
    validate: (input) => {
      const { grid, ...rest } = input as { grid: unknown }
      return { ...filter(rest), grid: readPageRequest(new InputReader({ grid })) }
    },
    async handle(input, ctx) {
      const [name, hidden] = await Promise.all([accountNames(deps), hiddenCashboxes(deps, ctx)])
      const found = await tablePage<PaymentRow>(
        deps.t.payments,
        {
          // Açık: kesinleşmemiş ya da dağıtılmamış tutarı olan tahsilat/ödeme
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(PAYMENT_RESOURCE) } }], open: [{ status: 'draft' }, { status: 'posted', residual: { notIn: ZERO } }] },
          where: {
            direction: input.direction,
            ...(input.partnerId ? { partner_id: input.partnerId } : {}),
            ...(input.status ? { status: input.status } : {}),
            ...(input.open ? { residual: { notIn: ZERO } } : {}),
            cashbox_id: { notIn: [...hidden] },
          },
          orderBy: [
            ['date', 'desc'],
            ['created_at', 'desc'],
          ],
        },
        input.grid,
        { number: 'number', ...partnerSearch(deps), account: ({ term }) => accountSearch(deps, term) }
      )
      const partners = await partnerNames(deps, found.rows.map((r) => r.partner_id))
      return { ...found, rows: found.rows.map((r) => toPayment(r, partners, name)) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PaymentDetailDto> = {
    query: GetPayment,
    access: READ,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    handle: async (input, ctx) => detail(deps, await load(deps, ctx, input.id)),
  }
  const exportList: QueryHandlerRegistration<PaymentFilter, Table> = {
    query: ExportPayments,
    access: READ,
    validate: filter,
    async handle(input, ctx) {
      return {
        columns: [
          { key: 'number', label: __('Numara') },
          { key: 'date', label: __('Tarih') },
          { key: 'partner_code', label: __('Cari kodu') },
          { key: 'partner', label: __('Cari') },
          { key: 'method', label: __('Yöntem') },
          { key: 'account', label: __('Kasa / banka') },
          { key: 'status', label: __('Durum') },
          { key: 'currency', label: __('Para birimi') },
          { key: 'amount', label: __('Tutar') },
          { key: 'amount_local', label: __('Tutar (yerel)') },
          { key: 'residual', label: __('Dağıtılmamış') },
          { key: 'reference', label: __('Referans') },
        ],
        rows: (await listOf(deps, ctx, input)).map((p) => ({
          number: p.number,
          date: p.date,
          partner_code: p.partnerCode,
          partner: p.partnerName,
          method: METHOD[p.method],
          account: p.accountName,
          status: STATUS[p.status],
          currency: p.currencyCode,
          amount: p.amount,
          amount_local: p.amountLocal,
          residual: p.residual,
          reference: p.reference,
        })),
      }
    },
  }
  type Partner = { id: string; code: string; name: string }
  const partners: QueryHandlerRegistration<Record<string, never>, readonly Partner[]> = {
    query: ListPaymentPartners,
    access: READ,
    handle: () => deps.partners.list(),
  }
  return [list, page, get, exportList, partners]
}

// --- Komutlar -----------------------------------------------------------------------------------

export function paymentCommandHandlers(deps: FinanceDeps) {
  const create: CommandHandlerRegistration<PaymentInput & { direction: PaymentDirection }, PaymentDetailDto> = {
    command: CreatePayment,
    access: CREATE,
    validate: validator((r, input) => ({ ...readPayment(r, input), direction: readDirection(r) })),
    handle: async (input, ctx) => reload(deps, await createDraft(deps, ctx, input.direction, input)),
  }
  const update: CommandHandlerRegistration<PaymentInput & Ref, PaymentDetailDto> = {
    command: UpdatePayment,
    access: CREATE,
    validate: validator((r, input) => ({ ...readPayment(r, input), ...readRef(r) })),
    async handle(input, ctx) {
      const r = await load(deps, ctx, input.id, true)
      if (r.status !== 'draft') throw new ConflictError(__('Kesinleşmiş kayıt değiştirilemez; iptal edip yeniden girin.'))
      const values = await resolve(deps, ctx, r.direction, input)
      await deps.t.payments.updateVersioned({ id: r.id }, input.version, {
        ...values,
        updated_at: ctx.now().toISOString(),
      })
      await writeAllocations(deps, ctx, r.id, input)
      ctx.audit.resource(PAYMENT_RESOURCE, r.id)
      return reload(deps, r.id)
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePayment,
    access: CREATE,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle(input, ctx) {
      const r = await load(deps, ctx, input.id, true)
      if (r.status !== 'draft')
        throw new ConflictError(__('Yalnızca taslak kayıt silinebilir; kesinleşmiş kayıt iptal edilir.'))
      await deps.t.allocations.delete({ payment_id: r.id })
      await deps.t.payments.delete({ id: r.id })
      ctx.audit.resource(PAYMENT_RESOURCE, r.id, { status: { before: r.status } })
    },
  }
  const post: CommandHandlerRegistration<Ref, PaymentDetailDto> = {
    command: PostPayment,
    access: POST,
    validate: validator(readRef),
    async handle(input, ctx) {
      await postPayment(deps, ctx, await load(deps, ctx, input.id, true), input.version)
      return reload(deps, input.id)
    },
  }
  const cancel: CommandHandlerRegistration<Ref & { reason: string }, PaymentDetailDto> = {
    command: CancelPayment,
    access: { permission: 'finance.payment.cancel' },
    validate: validator((r) => ({ ...readRef(r), reason: r.text('reason', { required: true, max: 500 }) ?? '' })),
    async handle(input, ctx) {
      await cancelPayment(deps, ctx, await load(deps, ctx, input.id, true), input)
      return reload(deps, input.id)
    },
  }
  const register: CommandHandlerRegistration<RegisterPaymentInput, PaymentDetailDto> = {
    command: RegisterPayment,
    access: POST,
    validate: validator((r, input) => {
      const key = r.text('idempotencyKey', { pattern: /^[\w.:-]{1,120}$/ }) || undefined
      const hasSource = !!(input as { source?: unknown } | null)?.source
      return {
        ...readPayment(r, input),
        direction: readDirection(r),
        ...(hasSource ? { source: readSource(r) } : {}),
        ...(key ? { idempotencyKey: key } : {}),
      }
    }),
    handle: (input, ctx) => registerPayment(deps, ctx, input),
  }
  return [create, update, remove, post, cancel, register]
}
