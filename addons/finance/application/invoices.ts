/**
 * Fatura (Modül Kitapçığı finance, "Durum makinesi · Fatura" ve iş kuralları 1, 2, 3, 5, 6, 7,
 * 14, 15): taslak → (onay kuralı varsa) onay bekliyor → kesinleşmiş → iptal. Kesinleşmede numara
 * seriden alınır, vade taksitleri ve cari hareket yazılır, `finance.invoice-posted.v1` yayımlanır.
 *
 * Satış yönlü faturalar (`finance.invoice.*`) ve satıcı faturaları (`finance.vendor-bill.*`) aynı
 * kuralları paylaşır; komutlar ve izinler yöne göre ayrıdır.
 */
import {
  AuthorizationError,
  ConflictError,
  DomainError,
  Money,
  NotFoundError,
  ValidationError,
  convertMoney,
} from '@atlas/kernel'
import {
  ID,
  InputReader,
  defineCommand,
  type CommandDefinition,
  type CommandHandlerRegistration,
  type HandlerContext,
  type InputIssue,
  type QueryDefinition,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CanCancelInvoice,
  CanPostOnDate,
  CancelInvoice,
  CancelVendorBill,
  CreateInvoice,
  CreateInvoiceDraft,
  CreateVendorBill,
  CreateVendorBillDraft,
  DeleteInvoice,
  DeleteVendorBill,
  ExportInvoices,
  ExportVendorBills,
  GetInvoice,
  GetInvoiceLookups,
  GetVendorBill,
  InvoiceCancelledV1,
  InvoiceNumbering,
  InvoicePostedV1,
  ListInvoices,
  ListInvoicesBySource,
  ListVendorBills,
  ListVendorBillsBySource,
  PostInvoice,
  PostVendorBill,
  SaveInvoiceLines,
  SaveVendorBillLines,
  UpdateInvoice,
  UpdateVendorBill,
  type CreateInvoiceDraftInput,
  type CreateVendorBillDraftInput,
  type DispatchRefDto,
  type InvoiceDetailDto,
  type InvoiceDto,
  type InvoiceFilter,
  type InvoiceInput,
  type InvoiceLineDto,
  type InvoiceLineInput,
  type InvoiceLookupsDto,
  type InvoiceSourceDto,
} from '../contracts/index.ts'
import {
  INVOICE_ACTIONS,
  TYPE_INFO,
  cancelBlocker,
  ledgerAmounts,
  paymentState,
  type Direction,
  type InvoiceType,
} from '../domain/invoice.ts'
import {
  APPROVAL_INVOICE,
  APPROVAL_VENDOR_BILL,
  DATE,
  INVOICE_RESOURCE,
  LOCAL_CURRENCY,
  RECORD,
  SEQUENCES,
  today,
  type FinanceDeps,
} from './deps.ts'
import { buildLines, lineInput, readLines, type BuiltLines } from './lines.ts'
import type { PartnerRef } from './ports/catalog.ts'
import { settlementsOf } from './settlement.ts'
import type { InvoiceLineRow, InvoiceRow, InvoiceTaxRow } from './rows.ts'

type Ctx = Omit<HandlerContext, 'publish'>
type Names = ReadonlyMap<string, { code: string; name: string }>

export const invoiceLink = (row: Pick<InvoiceRow, 'id' | 'direction'>) =>
  `/finance/${row.direction === 'out' ? 'invoices' : 'bills'}/${row.id}`

// --- Yön yapılandırması -------------------------------------------------------------------------

interface Side {
  readonly direction: Direction
  /** Elle açılan ve kaynak komutundan gelen faturanın türü (iade türleri sonraki dilimde) */
  readonly type: InvoiceType
  readonly label: string
  readonly approval: string
  readonly perms: {
    read: string
    create: string
    update: string
    delete: string
    post: string
    cancel: string
    export: string
  }
}

export const SIDES: Record<Direction, Side> = {
  out: {
    direction: 'out',
    type: 'sale',
    label: 'Satış faturası',
    approval: APPROVAL_INVOICE,
    perms: {
      read: 'finance.invoice.read',
      create: 'finance.invoice.create',
      update: 'finance.invoice.update',
      delete: 'finance.invoice.delete',
      post: 'finance.invoice.post',
      cancel: 'finance.invoice.cancel',
      export: 'finance.invoice.export',
    },
  },
  in: {
    direction: 'in',
    type: 'purchase',
    label: 'Alış faturası',
    approval: APPROVAL_VENDOR_BILL,
    perms: {
      read: 'finance.vendor-bill.read',
      create: 'finance.vendor-bill.create',
      update: 'finance.vendor-bill.create',
      delete: 'finance.vendor-bill.create',
      post: 'finance.vendor-bill.post',
      cancel: 'finance.vendor-bill.cancel',
      export: 'finance.vendor-bill.read',
    },
  },
}

// --- Dönüşümler ---------------------------------------------------------------------------------

const json = <T>(text: string, fallback: T): T => {
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

export function toInvoice(r: InvoiceRow, names: Names): InvoiceDto {
  const p = names.get(r.partner_id)
  return {
    id: r.id,
    number: r.number ?? '',
    direction: r.direction,
    type: r.type,
    status: r.status,
    paymentState: r.status === 'posted' ? paymentState(r.payable, r.residual) : null,
    partnerId: r.partner_id,
    partnerCode: p?.code ?? '',
    partnerName: p?.name ?? '',
    invoiceDate: r.invoice_date,
    dueDate: r.due_date,
    dueDateManual: r.due_date_manual === 1,
    paymentTermId: r.payment_term_id,
    currencyCode: r.currency_code,
    rate: r.rate,
    totals: {
      subtotal: r.subtotal,
      discount: r.discount_total,
      tax: r.tax_total,
      withholding: r.withholding_total,
      total: r.total,
      payable: r.payable,
      totalLocal: r.total_local,
      payableLocal: r.payable_local,
    },
    residual: r.residual,
    supplierInvoiceNo: r.supplier_invoice_no,
    returnOfInvoiceId: r.return_of_invoice_id,
    dispatchRefs: json<DispatchRefDto[]>(r.dispatch_refs, []),
    source: r.source_type ? { module: r.source_module, type: r.source_type, id: r.source_id } : null,
    approvalRequestId: r.approval_request_id,
    cancelReason: r.cancel_reason,
    notes: r.notes,
    postedAt: r.posted_at,
    version: r.version,
    createdAt: r.created_at,
  }
}

const toLine = (l: InvoiceLineRow, variants: Names): InvoiceLineDto => {
  const [n, d] = l.discount_rate.split('/').map(Number)
  return {
    id: l.id,
    sequence: l.sequence,
    variantId: l.variant_id,
    variantCode: l.variant_id ? (variants.get(l.variant_id)?.code ?? '') : '',
    description: l.description,
    qty: l.qty,
    uomCode: l.uom_code,
    unitPrice: l.unit_price,
    discountRate: d ? String(Math.round(((n ?? 0) / d) * 10000) / 100) : '0',
    discountAmount: l.discount_amount,
    netAmount: l.net_amount,
    taxAmount: l.tax_amount,
    withheldAmount: l.withheld_amount,
    taxIds: json<string[]>(l.tax_ids, []),
    taxText: l.tax_text,
    withholdingCode: l.withholding_code,
    exemptionCode: l.exemption_code,
    accountRole: l.account_role,
    source: l.source_type
      ? { module: l.source_module, type: l.source_type, id: l.source_id, lineId: l.source_line_id }
      : null,
  }
}

const toTax = (t: InvoiceTaxRow) => ({
  taxId: t.tax_id,
  type: t.tax_type,
  taxCode: t.tax_code,
  rate: t.rate,
  baseAmount: t.base_amount,
  amount: t.amount,
  withholdingCode: t.withholding_code,
  withheldAmount: t.withheld_amount,
  exemptionCode: t.exemption_code,
})

export async function partnerNames(deps: FinanceDeps): Promise<Names> {
  return new Map((await deps.partners.list()).map((p) => [p.id, { code: p.code, name: p.name }]))
}
async function variantNames(deps: FinanceDeps): Promise<Names> {
  if (!deps.modules.has('product')) return new Map()
  return new Map((await deps.products.variants()).map((v) => [v.id, { code: v.code, name: v.name }]))
}

const notFound = (side: Side) => new NotFoundError(`${side.label} bulunamadı.`)

async function loadInvoice(deps: FinanceDeps, side: Side, id: string, lock = false): Promise<InvoiceRow> {
  const row = lock ? await deps.t.invoices.lockForUpdate({ id }) : await deps.t.invoices.findOne({ id })
  if (!row || row.direction !== side.direction) throw notFound(side)
  return row
}

const invoiceLines = (deps: FinanceDeps, invoiceId: string) =>
  deps.t.invoiceLines.find({ invoice_id: invoiceId }, { orderBy: [['sequence', 'asc']] })

export async function invoiceDetail(deps: FinanceDeps, side: Side, id: string): Promise<InvoiceDetailDto> {
  const r = await loadInvoice(deps, side, id)
  const [lines, taxes, installments, partners, variants, settlements] = await Promise.all([
    invoiceLines(deps, id),
    deps.t.invoiceTaxes.find({ invoice_id: id }),
    deps.t.installments.find({ invoice_id: id }, { orderBy: [['due_date', 'asc']] }),
    partnerNames(deps),
    variantNames(deps),
    settlementsOf(deps, 'invoice', id),
  ])
  return {
    ...toInvoice(r, partners),
    lines: lines.map((l) => toLine(l, variants)),
    taxes: taxes.map(toTax),
    installments: installments.map((i) => ({ dueDate: i.due_date, amount: i.amount, residual: i.residual })),
    settlements,
  }
}

// --- Girdi --------------------------------------------------------------------------------------

function readDispatchRefs(r: InputReader, raw: unknown): DispatchRefDto[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'dispatchRefs', message: 'liste olmalı' })
    return undefined
  }
  return raw.slice(0, 50).map((item, i) => {
    const d = new InputReader(item)
    const out = {
      no: d.text('no', { required: true, max: 40 }) ?? '',
      date: d.text('date', { required: true, pattern: DATE, patternMessage: 'YYYY-AA-GG' }) ?? '',
    }
    r.absorb(`dispatchRefs.${i}`, d)
    return out
  })
}

function readHeader(r: InputReader, input: unknown, withLines: boolean): InvoiceInput {
  const date = (path: string) => r.text(path, { pattern: DATE, patternMessage: 'YYYY-AA-GG' })
  const value: Record<string, unknown> = { partnerId: r.text('partnerId', { required: true, pattern: ID }) ?? '' }
  const put = (k: string, v: unknown) => {
    if (v !== undefined && v !== '') value[k] = v
  }
  put('invoiceDate', date('invoiceDate'))
  put('dueDate', date('dueDate'))
  put('paymentTermId', r.text('paymentTermId', { pattern: ID }))
  put('currencyCode', r.text('currencyCode', { pattern: /^[A-Z]{3}$/ }))
  put('supplierInvoiceNo', r.text('supplierInvoiceNo', { max: 40 }))
  put('notes', r.text('notes', { max: 2000 }))
  put('dispatchRefs', readDispatchRefs(r, (input as { dispatchRefs?: unknown } | null)?.dispatchRefs))
  if (withLines) {
    const lines = readLines(r, (input as { lines?: unknown } | null)?.lines)
    if (lines.length) value.lines = lines
  }
  return value as unknown as InvoiceInput
}

export function readSource(r: InputReader): InvoiceSourceDto {
  const s = r.nested('source')
  const out = {
    module: s.text('module', { required: true, pattern: /^[a-z][a-z0-9-]{1,40}$/ }) ?? '',
    type: s.text('type', { required: true, pattern: /^[a-z][a-z0-9.-]{1,60}$/ }) ?? '',
    id: s.text('id', { required: true, pattern: ID }) ?? '',
  }
  r.absorb('source', s)
  return out
}

const ref = (input: unknown, extra?: (r: InputReader) => Record<string, unknown>) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  const more = extra?.(r) ?? {}
  r.done()
  return { id, version, ...more }
}

// --- Başlık ve hesap ----------------------------------------------------------------------------

type ResolvedHeader = Pick<
  InvoiceRow,
  | 'partner_id'
  | 'invoice_date'
  | 'due_date'
  | 'due_date_manual'
  | 'payment_term_id'
  | 'currency_code'
  | 'rate'
  | 'supplier_invoice_no'
  | 'dispatch_refs'
  | 'notes'
  | 'address_snapshot'
  | 'tax_profile_snapshot'
>

/**
 * Başlığı tamamlar ve denetler. Boş para birimi ve ödeme koşulu cari kartından gelir; kur belge
 * tarihindeki kurdur. Cari, fatura türünün rolünde (müşteri ya da tedarikçi) olmalıdır.
 */
async function resolveHeader(
  deps: FinanceDeps,
  ctx: Ctx,
  type: InvoiceType,
  input: InvoiceInput
): Promise<{ header: ResolvedHeader; partner: PartnerRef; explicitDue: boolean }> {
  const issues: InputIssue[] = []
  const info = TYPE_INFO[type]
  const partner = await deps.partners.get(input.partnerId)
  if (!partner) throw new ValidationError('Geçersiz girdi', [{ path: 'partnerId', message: 'cari bulunamadı' }])
  if (!partner.isActive) issues.push({ path: 'partnerId', message: 'pasif cari seçilemez' })
  if (!partner.roles.includes(info.role))
    issues.push({
      path: 'partnerId',
      message: info.role === 'customer' ? 'cari müşteri rolünde değil' : 'cari tedarikçi rolünde değil',
    })
  const date = input.invoiceDate ?? today(ctx)
  const currency = input.currencyCode ?? partner.currencyCode ?? LOCAL_CURRENCY
  if (!(await deps.refs.currencies()).includes(currency))
    issues.push({ path: 'currencyCode', message: 'para birimi tanımlı değil' })
  let rate = '1'
  if (currency !== LOCAL_CURRENCY) {
    const found = await deps.refs.rate(currency, date)
    if (found) rate = found
    else issues.push({ path: 'currencyCode', message: `${date} için ${currency} kuru yok; önce kuru girin` })
  }
  const term =
    input.paymentTermId ??
    (info.role === 'customer' ? partner.paymentTermCustomerId : partner.paymentTermSupplierId) ??
    null
  if (input.paymentTermId && !(await deps.refs.paymentTerms()).some((t) => t.id === input.paymentTermId))
    issues.push({ path: 'paymentTermId', message: 'ödeme koşulu bulunamadı' })
  if (input.dueDate && input.dueDate < date) issues.push({ path: 'dueDate', message: 'fatura tarihinden önce olamaz' })
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
  return {
    partner,
    explicitDue: !!input.dueDate,
    header: {
      partner_id: partner.id,
      invoice_date: date,
      due_date: input.dueDate ?? date,
      due_date_manual: input.dueDate ? 1 : 0,
      payment_term_id: term,
      currency_code: currency,
      rate,
      supplier_invoice_no: input.supplierInvoiceNo ?? '',
      dispatch_refs: JSON.stringify(input.dispatchRefs ?? []),
      notes: input.notes ?? '',
      address_snapshot: JSON.stringify(partner.invoiceAddress),
      tax_profile_snapshot: JSON.stringify(partner.taxProfile),
    },
  }
}

async function computeLines(
  deps: FinanceDeps,
  type: InvoiceType,
  header: Pick<ResolvedHeader, 'currency_code' | 'invoice_date'>,
  partner: PartnerRef,
  lines: readonly InvoiceLineInput[]
): Promise<BuiltLines> {
  const built = await buildLines(
    deps,
    { type, currency: header.currency_code, date: header.invoice_date, partner },
    lines
  )
  if (built.issues.length) throw new ValidationError('Geçersiz girdi', built.issues)
  return built
}

const local = (amount: Money, currency: string, rate: string) =>
  currency === LOCAL_CURRENCY ? amount : convertMoney(amount, rate, LOCAL_CURRENCY)

function totalsPatch(built: BuiltLines, currency: string, rate: string) {
  const t = built.computation.totals
  return {
    subtotal: t.subtotal.toDecimalString(),
    discount_total: t.discount.toDecimalString(),
    tax_total: t.tax.toDecimalString(),
    withholding_total: t.withheld.toDecimalString(),
    total: t.total.toDecimalString(),
    payable: t.payable.toDecimalString(),
    total_local: local(t.total, currency, rate).toDecimalString(),
    payable_local: local(t.payable, currency, rate).toDecimalString(),
    residual: t.payable.toDecimalString(),
  }
}

/** Vade: elle verilmediyse ödeme koşulunun son taksiti, koşul yoksa fatura tarihi. */
async function schedule(
  deps: FinanceDeps,
  header: Pick<InvoiceRow, 'payment_term_id' | 'invoice_date' | 'currency_code' | 'due_date'>,
  payable: string,
  explicitDue: boolean
): Promise<Array<{ dueDate: string; amount: string }>> {
  if (explicitDue || !header.payment_term_id || Number(payable) <= 0)
    return [{ dueDate: header.due_date, amount: payable }]
  const parts = await deps.refs.schedule(header.payment_term_id, header.invoice_date, payable, header.currency_code)
  return parts.length ? parts : [{ dueDate: header.due_date, amount: payable }]
}

async function writeLines(deps: FinanceDeps, ctx: Ctx, invoiceId: string, built: BuiltLines) {
  await deps.t.invoiceLines.delete({ invoice_id: invoiceId })
  await deps.t.invoiceTaxes.delete({ invoice_id: invoiceId })
  for (const l of built.lines)
    await deps.t.invoiceLines.insert({ ...l, id: ctx.newId(), company_id: ctx.companyId!, invoice_id: invoiceId })
  for (const t of built.taxes)
    await deps.t.invoiceTaxes.insert({ ...t, id: ctx.newId(), company_id: ctx.companyId!, invoice_id: invoiceId })
}

async function dueOf(
  deps: FinanceDeps,
  header: Pick<InvoiceRow, 'payment_term_id' | 'invoice_date' | 'currency_code' | 'due_date'>,
  built: BuiltLines,
  explicitDue: boolean
) {
  const parts = await schedule(deps, header, built.computation.totals.payable.toDecimalString(), explicitDue)
  return parts[parts.length - 1]!.dueDate
}

export interface CreateOptions {
  readonly source?: InvoiceSourceDto
  readonly idempotencyKey?: string
}

/** Taslak fatura açar (elle veya kaynak modül komutuyla; iş kuralı 15: her zaman taslak). */
export async function createInvoice(
  deps: FinanceDeps,
  ctx: Ctx,
  side: Side,
  input: InvoiceInput,
  options: CreateOptions = {}
): Promise<string> {
  const { header, partner, explicitDue } = await resolveHeader(deps, ctx, side.type, input)
  const built = await computeLines(deps, side.type, header, partner, input.lines ?? [])
  const now = ctx.now().toISOString()
  const row: InvoiceRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: null,
    direction: side.direction,
    type: side.type,
    status: 'draft',
    ...header,
    due_date: await dueOf(deps, header, built, explicitDue),
    ...totalsPatch(built, header.currency_code, header.rate),
    return_of_invoice_id: null,
    source_module: options.source?.module ?? '',
    source_type: options.source?.type ?? '',
    source_id: options.source?.id ?? '',
    idempotency_key: options.idempotencyKey ?? null,
    edocument_policy: 'auto',
    approval_request_id: null,
    cancel_reason: '',
    posted_at: '',
    posted_by: null,
    cancelled_at: '',
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.invoices.insert(row)
  await writeLines(deps, ctx, row.id, built)
  ctx.audit.resource(INVOICE_RESOURCE, row.id)
  return row.id
}

// --- Kesinleştirme ve iptal ---------------------------------------------------------------------

/** İç komut: base onay olayı sonucunu faturaya işler (yalnızca olay tüketicisi çağırır). */
export const ApplyInvoiceApproval = defineCommand<
  { requestId: string; documentId: string; decision: 'granted' | 'rejected'; reason?: string },
  void
>('finance.apply-invoice-approval.v1')

async function assertPostable(ctx: Ctx, r: InvoiceRow, side: Side) {
  const lines = await ctx.extensions.check(CanPostOnDate, {
    date: r.invoice_date,
    documentType: side.direction === 'out' ? 'invoice' : 'vendor_bill',
    documentId: r.id,
  })
  if (!lines.allow) throw new DomainError(lines.reason)
}

/**
 * Kesinleştirme: numara (genişleme noktası ya da seri), vade taksitleri, cari hareket ve olay.
 * Kur belge tarihinde sabitlenmiştir; yerel tutarlar taslakta hesaplanandır.
 */
async function markPosted(deps: FinanceDeps, ctx: HandlerContext, id: string) {
  const r = await deps.t.invoices.lockForUpdate({ id })
  if (!r) throw new NotFoundError('Fatura bulunamadı.')
  const side = SIDES[r.direction]
  await assertPostable(ctx, r, side)
  const number =
    (await ctx.extensions.provide(InvoiceNumbering, { invoiceId: r.id, type: r.type, date: r.invoice_date })) ??
    (await ctx.sequences.next(SEQUENCES[r.type].code, { date: r.invoice_date }))
  const now = ctx.now().toISOString()
  // Elle verilen vade ödeme koşulunun vadesinden farklıysa tek taksittir.
  const parts = await schedule(deps, r, r.payable, r.due_date_manual === 1)
  await deps.t.installments.delete({ invoice_id: r.id })
  for (const p of parts)
    await deps.t.installments.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      invoice_id: r.id,
      due_date: p.dueDate,
      amount: p.amount,
      residual: p.amount,
    })
  const dueDate = parts[parts.length - 1]!.dueDate
  await deps.t.invoices.update(
    { id: r.id },
    {
      number,
      status: 'posted',
      due_date: dueDate,
      residual: r.payable,
      approval_request_id: null,
      posted_at: now,
      posted_by: ctx.principal?.userId ?? null,
      updated_at: now,
    }
  )
  await deps.t.ledger.insert({
    id: ctx.newId(),
    company_id: ctx.companyId!,
    partner_id: r.partner_id,
    date: r.invoice_date,
    due_date: dueDate,
    doc_type: 'invoice',
    doc_id: r.id,
    doc_no: number,
    description: `${side.label} ${number}${r.supplier_invoice_no ? ` (${r.supplier_invoice_no})` : ''}`,
    ...ledgerAmounts(r.type, r.payable_local),
    currency_code: r.currency_code,
    amount_currency: r.payable,
    rate: r.rate,
    residual: r.payable,
    is_opening: 0,
    created_at: now,
  })
  const [lines, taxes] = await Promise.all([invoiceLines(deps, r.id), deps.t.invoiceTaxes.find({ invoice_id: r.id })])
  ctx.publish(InvoicePostedV1, {
    invoiceId: r.id,
    invoiceNo: number,
    direction: r.direction,
    type: r.type,
    partnerId: r.partner_id,
    invoiceDate: r.invoice_date,
    dueDate,
    currencyCode: r.currency_code,
    rate: r.rate,
    supplierInvoiceNo: r.supplier_invoice_no,
    source: r.source_type ? { module: r.source_module, type: r.source_type, id: r.source_id } : null,
    totals: {
      subtotal: r.subtotal,
      discount: r.discount_total,
      tax: r.tax_total,
      withholding: r.withholding_total,
      total: r.total,
      payable: r.payable,
      totalLocal: r.total_local,
      payableLocal: r.payable_local,
    },
    taxes: taxes.map(toTax),
    lines: lines.map((l) => ({
      lineId: l.id,
      sourceModule: l.source_module,
      sourceType: l.source_type,
      sourceId: l.source_id,
      sourceLineId: l.source_line_id,
      variantId: l.variant_id,
      description: l.description,
      qty: l.qty,
      uomCode: l.uom_code,
      unitPrice: netUnitPrice(l.net_amount, l.qty),
      netAmount: l.net_amount,
      taxAmount: l.tax_amount,
      withheldAmount: l.withheld_amount,
      accountRole: l.account_role,
      lineRef: String(l.sequence),
    })),
  })
  ctx.audit.resource(INVOICE_RESOURCE, r.id, {
    status: { before: r.status, after: 'posted' },
    number: { after: number },
  })
  await ctx.activity.note(INVOICE_RESOURCE, r.id, `${side.label} kesinleşti: ${number}.`)
}

/** İskonto sonrası birim fiyat (ölçek 4): satır matrahı / miktar, yarıma yuvarlı. */
export function netUnitPrice(net: string, qtyText: string): string {
  const [qi, qf = ''] = qtyText.split('.')
  const q = BigInt(`${qi}${qf.padEnd(3, '0').slice(0, 3)}`)
  if (q === 0n) return '0.0000'
  const [ni, nf = ''] = net.split('.')
  const minor = BigInt(`${ni}${nf.padEnd(2, '0').slice(0, 2)}`)
  // tutar (ölçek 2) → fiyat (ölçek 4): × 10^2; miktar ölçek 3 → × 10^3
  const num = minor * 100n * 1000n
  const scaled = (num * 2n + q) / (2n * q)
  return `${scaled / 10000n}.${(scaled % 10000n).toString().padStart(4, '0')}`
}

async function notifyCreator(ctx: Ctx, r: InvoiceRow, title: string, body?: string) {
  const audience = r.posted_by ? [r.posted_by] : []
  if (!audience.length) return
  await ctx.notifications.notify(audience, {
    kind: 'finance.invoice-status',
    title,
    ...(body ? { body } : {}),
    link: invoiceLink(r),
    resource: { type: INVOICE_RESOURCE, id: r.id },
  })
}

// --- Sorgular -----------------------------------------------------------------------------------

const STATUS: Record<string, string> = {
  draft: 'Taslak',
  pending_approval: 'Onayda',
  posted: 'Kesinleşti',
  cancelled: 'İptal',
}
const PAYMENT: Record<string, string> = { unpaid: 'Ödenmedi', partial: 'Kısmi', paid: 'Kapandı' }

async function listOf(deps: FinanceDeps, side: Side, input: InvoiceFilter | undefined) {
  const where = {
    direction: side.direction,
    ...(input?.partnerId ? { partner_id: input.partnerId } : {}),
    ...(input?.status ? { status: input.status } : {}),
    ...(input?.type ? { type: input.type } : {}),
  }
  const [rows, names] = await Promise.all([
    deps.t.invoices.find(where, {
      orderBy: [
        ['invoice_date', 'desc'],
        ['created_at', 'desc'],
      ],
    }),
    partnerNames(deps),
  ])
  return rows.map((r) => toInvoice(r, names))
}

function sideQueries(
  deps: FinanceDeps,
  side: Side,
  q: {
    list: QueryDefinition<InvoiceFilter, InvoiceDto[]>
    get: QueryDefinition<{ id: string }, InvoiceDetailDto>
    bySource: QueryDefinition<InvoiceSourceDto, InvoiceDto[]>
    export: QueryDefinition<
      InvoiceFilter,
      { columns: Array<{ key: string; label: string }>; rows: Array<Record<string, string>> }
    >
  }
) {
  const access = { permission: side.perms.read }
  const list: QueryHandlerRegistration<InvoiceFilter, InvoiceDto[]> = {
    query: q.list,
    access,
    handle: (input) => listOf(deps, side, input),
  }
  const get: QueryHandlerRegistration<{ id: string }, InvoiceDetailDto> = {
    query: q.get,
    access,
    handle: (input) => invoiceDetail(deps, side, input.id),
  }
  const bySource: QueryHandlerRegistration<InvoiceSourceDto, InvoiceDto[]> = {
    query: q.bySource,
    access,
    async handle(input) {
      const [rows, names] = await Promise.all([
        deps.t.invoices.find({ direction: side.direction, source_type: input.type, source_id: input.id }),
        partnerNames(deps),
      ])
      return rows.map((r) => toInvoice(r, names))
    },
  }
  const exportList: QueryHandlerRegistration<
    InvoiceFilter,
    { columns: Array<{ key: string; label: string }>; rows: Array<Record<string, string>> }
  > = {
    query: q.export,
    access: { permission: side.perms.export },
    async handle(input) {
      const rows = await listOf(deps, side, input)
      return {
        columns: [
          { key: 'number', label: 'Fatura no' },
          { key: 'date', label: 'Tarih' },
          { key: 'due', label: 'Vade' },
          { key: 'partner_code', label: 'Cari kodu' },
          { key: 'partner', label: 'Cari' },
          ...(side.direction === 'in' ? [{ key: 'supplier_no', label: 'Tedarikçi fatura no' }] : []),
          { key: 'status', label: 'Durum' },
          { key: 'payment', label: 'Ödeme' },
          { key: 'currency', label: 'Para birimi' },
          { key: 'subtotal', label: 'Matrah' },
          { key: 'tax', label: 'Vergi' },
          { key: 'withholding', label: 'Tevkifat' },
          { key: 'total', label: 'Toplam' },
          { key: 'payable', label: 'Ödenecek' },
          { key: 'payable_local', label: 'Ödenecek (yerel)' },
          { key: 'residual', label: 'Kalan' },
        ],
        rows: rows.map((r) => ({
          number: r.number,
          date: r.invoiceDate,
          due: r.dueDate,
          partner_code: r.partnerCode,
          partner: r.partnerName,
          supplier_no: r.supplierInvoiceNo,
          status: STATUS[r.status] ?? r.status,
          payment: r.paymentState ? (PAYMENT[r.paymentState] ?? '') : '',
          currency: r.currencyCode,
          subtotal: r.totals.subtotal,
          tax: r.totals.tax,
          withholding: r.totals.withholding,
          total: r.totals.total,
          payable: r.totals.payable,
          payable_local: r.totals.payableLocal,
          residual: r.residual,
        })),
      }
    },
  }
  return [list, get, bySource, exportList]
}

export function invoiceQueryHandlers(deps: FinanceDeps) {
  const lookups: QueryHandlerRegistration<{ direction: Direction }, InvoiceLookupsDto> = {
    query: GetInvoiceLookups,
    access: { permission: 'finance.workspace.read' },
    validate(input) {
      const r = new InputReader(input)
      const direction = r.text('direction', { required: true })
      if (direction !== 'out' && direction !== 'in') r.issues.push({ path: 'direction', message: 'out veya in' })
      r.done()
      return { direction: direction as Direction }
    },
    async handle(input) {
      const product = deps.modules.has('product')
      const scope = input.direction === 'out' ? 'sale' : 'purchase'
      const [partners, variants, units, currencies, paymentTerms, taxes, withholdings, exemptions] = await Promise.all([
        deps.partners.list(input.direction === 'out' ? 'customer' : 'supplier'),
        product ? deps.products.variants() : Promise.resolve([]),
        product ? deps.products.units() : Promise.resolve([]),
        deps.refs.currencies(),
        deps.refs.paymentTerms(),
        deps.refs.allTaxes(),
        deps.refs.withholdings(),
        deps.refs.exemptions(),
      ])
      return {
        partners,
        variants,
        units,
        currencies,
        paymentTerms,
        taxes: taxes
          .filter((t) => t.scope === 'both' || t.scope === scope)
          .map(({ id, name, type }) => ({ id, name, type })),
        withholdings: withholdings.map(({ code, name }) => ({ code, name })),
        exemptions,
        productInstalled: product,
      }
    },
  }
  return [
    ...sideQueries(deps, SIDES.out, {
      list: ListInvoices,
      get: GetInvoice,
      bySource: ListInvoicesBySource,
      export: ExportInvoices,
    }),
    ...sideQueries(deps, SIDES.in, {
      list: ListVendorBills,
      get: GetVendorBill,
      bySource: ListVendorBillsBySource,
      export: ExportVendorBills,
    }),
    lookups,
  ]
}

// --- Komutlar -----------------------------------------------------------------------------------

type Ref = { id: string; version: number }

function sideCommands(
  deps: FinanceDeps,
  side: Side,
  c: {
    create: CommandDefinition<InvoiceInput, InvoiceDetailDto>
    update: CommandDefinition<InvoiceInput & Ref, InvoiceDetailDto>
    lines: CommandDefinition<Ref & { lines: readonly InvoiceLineInput[] }, InvoiceDetailDto>
    post: CommandDefinition<Ref, InvoiceDetailDto>
    cancel: CommandDefinition<Ref & { reason: string }, InvoiceDetailDto>
    remove: CommandDefinition<{ id: string }, void>
  }
) {
  const p = (permission: string) => ({ permission })
  const create: CommandHandlerRegistration<InvoiceInput, InvoiceDetailDto> = {
    command: c.create,
    access: p(side.perms.create),
    validate(input) {
      const r = new InputReader(input)
      const v = readHeader(r, input, true)
      r.done()
      return v
    },
    async handle(input, ctx) {
      return invoiceDetail(deps, side, await createInvoice(deps, ctx, side, input))
    },
  }

  const update: CommandHandlerRegistration<InvoiceInput & Ref, InvoiceDetailDto> = {
    command: c.update,
    access: p(side.perms.update),
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const v = readHeader(r, input, false)
      r.done()
      return { ...v, id, version }
    },
    async handle(input, ctx) {
      const before = await loadInvoice(deps, side, input.id, true)
      if (!INVOICE_ACTIONS.edit.includes(before.status as 'draft'))
        throw new ConflictError('Kesinleşmiş fatura değiştirilemez; düzeltme için iptal veya iade faturası kullanın.')
      const { header, partner, explicitDue } = await resolveHeader(deps, ctx, before.type, input)
      const current = await invoiceLines(deps, before.id)
      const built = await computeLines(deps, before.type, header, partner, current.map(lineInput)).catch(
        (error: unknown) => {
          if (error instanceof ValidationError)
            throw new ValidationError('Satırlar yeni başlıkla hesaplanamadı; satırları düzeltin.', error.issues)
          throw error
        }
      )
      await deps.t.invoices.updateVersioned({ id: before.id }, input.version, {
        ...header,
        due_date: await dueOf(deps, header, built, explicitDue),
        ...totalsPatch(built, header.currency_code, header.rate),
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, before.id, built)
      ctx.audit.resource(INVOICE_RESOURCE, before.id)
      return invoiceDetail(deps, side, before.id)
    },
  }

  const saveLines: CommandHandlerRegistration<Ref & { lines: readonly InvoiceLineInput[] }, InvoiceDetailDto> = {
    command: c.lines,
    access: p(side.perms.update),
    validate: (input) =>
      ref(input, (r) => ({ lines: readLines(r, (input as { lines?: unknown } | null)?.lines) })) as Ref & {
        lines: readonly InvoiceLineInput[]
      },
    async handle(input, ctx) {
      const r = await loadInvoice(deps, side, input.id, true)
      if (r.status !== 'draft')
        throw new ConflictError('Kesinleşmiş fatura değiştirilemez; düzeltme için iptal veya iade faturası kullanın.')
      const partner = await deps.partners.get(r.partner_id)
      if (!partner) throw new ValidationError('Faturanın carisi bulunamadı.', [])
      const built = await computeLines(deps, r.type, r, partner, input.lines)
      await deps.t.invoices.updateVersioned({ id: r.id }, input.version, {
        due_date: await dueOf(deps, r, built, r.due_date_manual === 1),
        ...totalsPatch(built, r.currency_code, r.rate),
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, r.id, built)
      ctx.audit.resource(INVOICE_RESOURCE, r.id, { lines: { after: built.lines.length } })
      return invoiceDetail(deps, side, r.id)
    },
  }

  const post: CommandHandlerRegistration<Ref, InvoiceDetailDto> = {
    command: c.post,
    access: p(side.perms.post),
    validate: (input) => ref(input),
    async handle(input, ctx) {
      const r = await loadInvoice(deps, side, input.id, true)
      if (r.status !== 'draft') throw new ConflictError('Yalnızca taslak fatura kesinleştirilebilir.')
      if ((await deps.t.invoiceLines.count({ invoice_id: r.id })) === 0)
        throw new ValidationError('Satırı olmayan fatura kesinleştirilemez.', [])
      if (Number(r.total) <= 0) throw new ValidationError('Tutarı sıfır olan fatura kesinleştirilemez.', [])
      if (side.direction === 'in' && !r.supplier_invoice_no)
        throw new ValidationError('Geçersiz girdi', [
          { path: 'supplierInvoiceNo', message: 'tedarikçinin fatura numarası zorunlu' },
        ])
      await assertPostable(ctx, r, side)
      await deps.t.invoices.updateVersioned({ id: r.id }, input.version, { updated_at: ctx.now().toISOString() })
      // Onay kuralı varsa onaya düşer (sistem işlemleri onaysız geçer).
      const opened = ctx.principal?.userId
        ? await deps.approvals.request({
            documentType: side.approval,
            documentId: r.id,
            documentNo: `${side.label} taslağı`,
            title: `${side.label}: ${r.total} ${r.currency_code}`,
            amount: r.total_local,
            currency: LOCAL_CURRENCY,
            link: invoiceLink(r),
          })
        : undefined
      if (opened) {
        await deps.t.invoices.update(
          { id: r.id },
          {
            status: 'pending_approval',
            approval_request_id: opened.id,
            posted_by: ctx.principal?.userId ?? null,
            updated_at: ctx.now().toISOString(),
          }
        )
        await ctx.activity.note(INVOICE_RESOURCE, r.id, `Fatura onaya gönderildi (${opened.no}).`)
        ctx.audit.resource(INVOICE_RESOURCE, r.id, { status: { before: r.status, after: 'pending_approval' } })
      } else {
        await markPosted(deps, ctx, r.id)
      }
      return invoiceDetail(deps, side, r.id)
    },
  }

  const cancel: CommandHandlerRegistration<Ref & { reason: string }, InvoiceDetailDto> = {
    command: c.cancel,
    access: p(side.perms.cancel),
    validate: (input) =>
      ref(input, (r) => ({ reason: r.text('reason', { required: true, max: 500 }) ?? '' })) as Ref & { reason: string },
    async handle(input, ctx) {
      const r = await loadInvoice(deps, side, input.id, true)
      if (r.status !== 'posted') throw new ConflictError('Yalnızca kesinleşmiş fatura iptal edilebilir.')
      const blocker = cancelBlocker(r.payable, r.residual)
      if (blocker) throw new DomainError(blocker)
      await ctx.extensions.require(CanCancelInvoice, { invoiceId: r.id, invoiceNo: r.number ?? '', type: r.type })
      const now = ctx.now().toISOString()
      await deps.t.invoices.updateVersioned({ id: r.id }, input.version, {
        status: 'cancelled',
        cancel_reason: input.reason,
        residual: '0.00',
        cancelled_at: now,
        updated_at: now,
      })
      for (const i of await deps.t.installments.find({ invoice_id: r.id }))
        await deps.t.installments.update({ id: i.id }, { residual: '0.00' })
      // İş kuralı 7: cari hareket silinmez; ters kayıt yazılır ve iki kayıt kapanır.
      await deps.t.ledger.update({ doc_type: 'invoice', doc_id: r.id }, { residual: '0.00' })
      const date = today(ctx) > r.invoice_date ? today(ctx) : r.invoice_date
      await deps.t.ledger.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        partner_id: r.partner_id,
        date,
        due_date: date,
        doc_type: 'invoice_cancel',
        doc_id: r.id,
        doc_no: r.number ?? '',
        description: `${side.label} ${r.number} iptali: ${input.reason}`,
        ...ledgerAmounts(r.type, r.payable_local, true),
        currency_code: r.currency_code,
        amount_currency: r.payable,
        rate: r.rate,
        residual: '0.00',
        is_opening: 0,
        created_at: now,
      })
      ctx.publish(InvoiceCancelledV1, {
        invoiceId: r.id,
        invoiceNo: r.number ?? '',
        direction: r.direction,
        type: r.type,
        partnerId: r.partner_id,
        reason: input.reason,
        source: r.source_type ? { module: r.source_module, type: r.source_type, id: r.source_id } : null,
      })
      ctx.audit.resource(INVOICE_RESOURCE, r.id, {
        status: { before: r.status, after: 'cancelled' },
        reason: { after: input.reason },
      })
      return invoiceDetail(deps, side, r.id)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: c.remove,
    access: p(side.perms.delete),
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const r = await loadInvoice(deps, side, input.id, true)
      if (r.status !== 'draft')
        throw new ConflictError('Yalnızca taslak fatura silinebilir; kesinleşmiş fatura iptal edilir.')
      await deps.t.invoiceLines.delete({ invoice_id: r.id })
      await deps.t.invoiceTaxes.delete({ invoice_id: r.id })
      await deps.t.installments.delete({ invoice_id: r.id })
      await deps.t.invoices.delete({ id: r.id })
      ctx.audit.resource(INVOICE_RESOURCE, r.id, { status: { before: r.status } })
    },
  }

  return [create, update, saveLines, post, cancel, remove]
}

/** Kaynak komutu: aynı idempotency anahtarı ilk taslağı döndürür (iş kuralı 15, kabul 6). */
function draftCommand<I extends CreateInvoiceDraftInput | CreateVendorBillDraftInput>(
  deps: FinanceDeps,
  side: Side,
  command: CommandDefinition<I, InvoiceDetailDto>
): CommandHandlerRegistration<I, InvoiceDetailDto> {
  return {
    command,
    access: { permission: side.perms.create },
    validate(input) {
      const r = new InputReader(input)
      const head = readHeader(r, input, true)
      const source = readSource(r)
      const idempotencyKey = r.text('idempotencyKey', { required: true, pattern: /^[\w.:-]{1,120}$/ }) ?? ''
      if (!head.lines?.length) r.issues.push({ path: 'lines', message: 'en az bir satır gerekli' })
      r.done()
      return { ...head, source, idempotencyKey } as unknown as I
    },
    async handle(input, ctx) {
      const existing = await deps.t.invoices.findOne({ idempotency_key: input.idempotencyKey })
      if (existing) {
        if (existing.direction !== side.direction || existing.source_id !== input.source.id)
          throw new ConflictError('Bu idempotency anahtarı başka bir belge için kullanılmış.')
        return invoiceDetail(deps, side, existing.id)
      }
      const id = await createInvoice(deps, ctx, side, input as InvoiceInput, {
        source: input.source,
        idempotencyKey: input.idempotencyKey,
      })
      await ctx.activity.note(INVOICE_RESOURCE, id, `${input.source.type} belgesinden taslak açıldı.`)
      return invoiceDetail(deps, side, id)
    },
  }
}

export function invoiceCommandHandlers(deps: FinanceDeps) {
  const applyApproval: CommandHandlerRegistration<
    { requestId: string; documentId: string; decision: 'granted' | 'rejected'; reason?: string },
    void
  > = {
    command: ApplyInvoiceApproval,
    access: RECORD,
    async handle(input, ctx) {
      const r = await deps.t.invoices.lockForUpdate({ id: input.documentId })
      if (!r || r.status !== 'pending_approval' || r.approval_request_id !== input.requestId) return
      await deps.t.invoices.updateVersioned({ id: r.id }, r.version, { updated_at: ctx.now().toISOString() })
      if (input.decision === 'rejected') {
        await deps.t.invoices.update(
          { id: r.id },
          { status: 'draft', approval_request_id: null, updated_at: ctx.now().toISOString() }
        )
        await ctx.activity.note(INVOICE_RESOURCE, r.id, `Onay reddedildi: ${input.reason ?? ''}`.trim())
        ctx.audit.resource(INVOICE_RESOURCE, r.id, { status: { before: r.status, after: 'draft' } })
        await notifyCreator(ctx, r, 'Fatura onayı reddedildi', input.reason)
        return
      }
      try {
        await markPosted(deps, ctx, r.id)
      } catch (error) {
        if (!(error instanceof DomainError || error instanceof AuthorizationError)) throw error
        await deps.t.invoices.update({ id: r.id }, { status: 'draft', approval_request_id: null })
        await ctx.activity.note(INVOICE_RESOURCE, r.id, `${error.message} Fatura taslağa döndü.`)
        await notifyCreator(ctx, r, 'Fatura kesinleştirilemedi', error.message)
        return
      }
      await notifyCreator(ctx, r, 'Fatura onaylandı ve kesinleşti')
    },
  }
  return [
    ...sideCommands(deps, SIDES.out, {
      create: CreateInvoice,
      update: UpdateInvoice,
      lines: SaveInvoiceLines,
      post: PostInvoice,
      cancel: CancelInvoice,
      remove: DeleteInvoice,
    }),
    ...sideCommands(deps, SIDES.in, {
      create: CreateVendorBill,
      update: UpdateVendorBill,
      lines: SaveVendorBillLines,
      post: PostVendorBill,
      cancel: CancelVendorBill,
      remove: DeleteVendorBill,
    }),
    draftCommand(deps, SIDES.out, CreateInvoiceDraft),
    draftCommand(deps, SIDES.in, CreateVendorBillDraft),
    applyApproval,
  ]
}
