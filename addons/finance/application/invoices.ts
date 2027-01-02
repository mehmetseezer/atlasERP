/**
 * Fatura (Modül Kitapçığı finance, "Durum makinesi · Fatura" ve iş kuralları 1, 2, 3, 5, 6, 7,
 * 14, 15): taslak → (onay kuralı varsa) onay bekliyor → kesinleşmiş → iptal. Kesinleşmede numara
 * seriden alınır, vade taksitleri ve cari hareket yazılır, `finance.invoice-posted.v1` yayımlanır.
 *
 * Satış tarafı (`finance.invoice.*`: satış ve satış iadesi) ve satın alma tarafı
 * (`finance.vendor-bill.*`: alış ve alış iadesi) aynı kuralları paylaşır; komutlar ve izinler tarafa
 * göre ayrıdır. Yön (`out`/`in`) belgeyi kimin düzenlediğidir: satış iadesini müşteri, alış iadesini
 * biz düzenleriz.
 */
import {
  AuthorizationError,
  ConflictError,
  DomainError,
  Money,
  NotFoundError,
  ValidationError,
  convertMoney,
  __,
  sourceText,
  translated,
} from '@atlas/kernel'
import {
  defineCommand,
  ID,
  InputReader,
  readPageRequest,
  tablePage,
  type CommandDefinition,
  type CommandHandlerRegistration,
  type HandlerContext,
  type InputIssue,
  type PageRequest,
  type PageResult,
  type QueryDefinition,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CanCancelInvoice,
  CanPostInvoice,
  CanPostOnDate,
  CancelInvoice,
  CancelVendorBill,
  CreateInvoice,
  CreateInvoiceDraft,
  CreateReturnInvoice,
  CreateSourceReturnInvoices,
  CreateVendorBill,
  CreateVendorBillDraft,
  CreateVendorReturnInvoice,
  CreateVendorSourceReturnInvoices,
  DeleteInvoice,
  DeleteVendorBill,
  ExportInvoices,
  ExportVendorBills,
  GetInvoice,
  GetInvoiceLookups,
  GetVendorBillLookups,
  GetSourceReturn,
  GetVendorBill,
  GetVendorSourceReturn,
  InvoiceCancelledV1,
  InvoiceDraftDeletedV1,
  InvoiceNumbering,
  InvoicePostedV1,
  ListInvoices,
  ListInvoicesBySource,
  ListVendorBills,
  ListVendorBillsBySource,
  PostInvoice,
  PostVendorBill,
  SaveInvoiceLines,
  SaveReturnLines,
  SaveVendorBillLines,
  SaveVendorReturnLines,
  UpdateInvoice,
  UpdateVendorBill,
  PageInvoices,
  PageVendorBills,
  type CreateInvoiceDraftInput,
  type CreateReturnInput,
  type CreateVendorBillDraftInput,
  type DispatchRefDto,
  type InvoiceDetailDto,
  type InvoiceDto,
  type InvoiceFilter,
  type InvoiceInput,
  type InvoiceLineDto,
  type InvoiceLineInput,
  type InvoiceLookupsDto,
  type InvoiceRefDto,
  type InvoiceSourceDto,
  type PurchaseDocumentDto,
  type ReturnLineInput,
  type ReturnableLineDto,
  type SourceReturnDto,
  type SourceReturnInput,
  type SourceReturnResult,
} from '../contracts/index.ts'
import {
  INVOICE_ACTIONS,
  TYPE_INFO,
  cancelBlocker,
  isReturn,
  ledgerAmounts,
  paymentState,
  qty,
  qtyText,
  type Direction,
  type InvoiceType,
} from '../domain/invoice.ts'
import { requireCancelDates } from './accounts.ts'
import {
  APPROVAL_INVOICE,
  APPROVAL_VENDOR_BILL,
  DATE,
  FX_SOURCE,
  INVOICE_RESOURCE,
  LOCAL_CURRENCY,
  RECORD,
  SEQUENCES,
  today,
  type FinanceDeps,
} from './deps.ts'
import {
  buildLines,
  lineInput,
  readLines,
  withholdingBelowLimit,
  type BuildLineInput,
  type BuiltLines,
} from './lines.ts'
import type { PartnerRef } from './ports/catalog.ts'
import {
  activeReturns,
  buildReturnLines,
  loadOrigin,
  planSourceReturn,
  readReturnLines,
  readSourceReturnLines,
  returnableQty,
  type ReturnOrigin,
} from './return-lines.ts'
import { applyFxInvoice, fxDifferenceFor, isFxInvoice, restoreFxDifference } from './fx-posting.ts'
import { loadSettings } from './settings.ts'
import { settleReturn, settleSource, settlementsOf } from './settlement.ts'
import { ZERO, type InvoiceLineRow, type InvoiceRow, type InvoiceTaxRow, type LedgerRow } from './rows.ts'

type Ctx = Omit<HandlerContext, 'publish'>
type Names = ReadonlyMap<string, { code: string; name: string }>

const sideOf = (type: InvoiceType): Side => (TYPE_INFO[type].role === 'customer' ? SIDES.sales : SIDES.purchase)

export const invoiceLink = (row: Pick<InvoiceRow, 'id' | 'type'>) => `/finance/${sideOf(row.type).path}/${row.id}`

// --- Taraf yapılandırması -----------------------------------------------------------------------

const TYPE_LABEL: Record<InvoiceType, string> = translated({
  sale: 'Satış faturası',
  sale_return: 'Satış iade faturası',
  purchase: 'Alış faturası',
  purchase_return: 'Alış iade faturası',
  freelance: 'Serbest meslek makbuzu',
  expense_slip: 'Gider pusulası',
})

export interface Side {
  readonly path: 'invoices' | 'bills'
  readonly type: InvoiceType
  readonly returnType: InvoiceType
  /** Aynı tarafta elle açılan özel belgeler */
  readonly documents: readonly PurchaseDocumentDto[]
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

export const SIDES: Record<'sales' | 'purchase', Side> = {
  sales: {
    path: 'invoices',
    type: 'sale',
    returnType: 'sale_return',
    documents: [],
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
  purchase: {
    path: 'bills',
    type: 'purchase',
    returnType: 'purchase_return',
    documents: ['freelance', 'expense_slip'],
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
    holdReason: r.hold_reason,
    edocumentPolicy: r.edocument_policy,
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

export async function partnerNames(deps: FinanceDeps, ids?: readonly string[]): Promise<Names> {
  const partners = ids ? await deps.partners.names({ ids }) : await deps.partners.list()
  return new Map(partners.map((p) => [p.id, { code: p.code, name: p.name }]))
}
/** Liste süzgeci: adı ya da kodu metinle başlayan carilerin belgeleri */
export const partnerSearch = (deps: FinanceDeps) => {
  const by = (key: 'name' | 'code') => async ({ term }: { readonly term: string }) => [
    { partner_id: { in: (await deps.partners.names({ [key]: term })).map((p) => p.id) } },
  ]
  return { partner: by('name'), partnerCode: by('code') }
}
async function variantNames(deps: FinanceDeps): Promise<Names> {
  if (!deps.modules.has('product')) return new Map()
  return new Map((await deps.products.variants()).map((v) => [v.id, { code: v.code, name: v.name }]))
}

const notFound = (side: Side) => new NotFoundError(__('{type} bulunamadı.', { type: TYPE_LABEL[side.type] }))
const typesOf = (side: Side): InvoiceType[] => [side.type, ...side.documents, side.returnType]
const inSide = (side: Side, r: Pick<InvoiceRow, 'type'>) => typesOf(side).includes(r.type)

async function loadInvoice(deps: FinanceDeps, side: Side, id: string, lock = false): Promise<InvoiceRow> {
  const row = lock ? await deps.t.invoices.lockForUpdate({ id }) : await deps.t.invoices.findOne({ id })
  if (!row || !inSide(side, row)) throw notFound(side)
  return row
}

const invoiceLines = (deps: FinanceDeps, invoiceId: string) =>
  deps.t.invoiceLines.find({ invoice_id: invoiceId }, { orderBy: [['sequence', 'asc']] })

const toRef = (r: InvoiceRow): InvoiceRefDto => ({
  id: r.id,
  number: r.number ?? '',
  status: r.status,
  invoiceDate: r.invoice_date,
  payable: r.payable,
})

/** Taslak iadede asıl faturanın satırları ve bu iadede girilebilecek en yüksek miktar. */
async function returnableLines(
  deps: FinanceDeps,
  origin: ReturnOrigin,
  returnId: string,
  own: readonly InvoiceLineRow[]
): Promise<ReturnableLineDto[]> {
  const left = await returnableQty(deps, origin, returnId)
  return origin.lines.map((l) => ({
    lineId: l.id,
    description: l.description,
    uomCode: l.uom_code,
    unitPrice: l.unit_price,
    qty: l.qty,
    returnable: qtyText(left.get(l.id)!),
    selected: own.find((o) => o.return_of_line_id === l.id)?.qty ?? '0',
  }))
}

export const vendorBillDetail = (deps: FinanceDeps, id: string) => invoiceDetail(deps, SIDES.purchase, id)
async function invoiceDetail(deps: FinanceDeps, side: Side, id: string): Promise<InvoiceDetailDto> {
  const r = await loadInvoice(deps, side, id)
  const [lines, taxes, installments, partners, variants, settlements] = await Promise.all([
    invoiceLines(deps, id),
    deps.t.invoiceTaxes.find({ invoice_id: id }),
    deps.t.installments.find({ invoice_id: id }, { orderBy: [['due_date', 'asc']] }),
    partnerNames(deps),
    variantNames(deps),
    settlementsOf(deps, 'invoice', id),
  ])
  const origin = r.return_of_invoice_id ? await loadOrigin(deps, r.return_of_invoice_id) : undefined
  return {
    ...toInvoice(r, partners),
    returnOf: origin ? toRef(origin.invoice) : null,
    returns: isReturn(r.type) ? [] : (await activeReturns(deps, id)).map(toRef),
    returnableLines: origin && r.status === 'draft' ? await returnableLines(deps, origin, id, lines) : [],
    lines: lines.map((l) => toLine(l, variants)),
    taxes: taxes.map(toTax),
    installments: installments.map((i) => ({ dueDate: i.due_date, amount: i.amount, residual: i.residual })),
    settlements,
    withholdingBelowLimit: r.status === 'draft' ? await withholdingBelowLimit(deps, r, lines) : null,
  }
}

// --- Girdi --------------------------------------------------------------------------------------

function readDispatchRefs(r: InputReader, raw: unknown): DispatchRefDto[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'dispatchRefs', message: __('liste olmalı') })
    return undefined
  }
  return raw.slice(0, 50).map((item, i) => {
    const d = new InputReader(item)
    const out = {
      no: d.text('no', { required: true, max: 40 }) ?? '',
      date: d.text('date', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? '',
    }
    r.absorb(`dispatchRefs.${i}`, d)
    return out
  })
}

function readHeader(r: InputReader, input: unknown, withLines: boolean): InvoiceInput {
  const date = (path: string) => r.text(path, { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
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

export function readSource(r: InputReader, path = 'source'): InvoiceSourceDto {
  const s = r.nested(path)
  const out = {
    module: s.text('module', { required: true, pattern: /^[a-z][a-z0-9-]{1,40}$/ }) ?? '',
    type: s.text('type', { required: true, pattern: /^[a-z][a-z0-9.-]{1,60}$/ }) ?? '',
    id: s.text('id', { required: true, pattern: ID }) ?? '',
  }
  r.absorb(path, s)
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
  input: InvoiceInput,
  fx = false
): Promise<{ header: ResolvedHeader; partner: PartnerRef; explicitDue: boolean }> {
  const issues: InputIssue[] = []
  const info = TYPE_INFO[type]
  const partner = await deps.partners.get(input.partnerId)
  if (!partner) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'partnerId', message: __('cari bulunamadı') }])
  if (!partner.isActive) issues.push({ path: 'partnerId', message: __('pasif cari seçilemez') })
  // Kur farkı farkın yönüne göre kesilir: yalnızca müşteri olan cari de bize kur farkı faturası kesebilir.
  if (!fx && !partner.roles.includes(info.role))
    issues.push({
      path: 'partnerId',
      message: info.role === 'customer' ? __('cari müşteri rolünde değil') : __('cari tedarikçi rolünde değil'),
    })
  const date = input.invoiceDate ?? today(ctx)
  const currency = input.currencyCode ?? partner.currencyCode ?? LOCAL_CURRENCY
  if (!(await deps.refs.currencies()).includes(currency))
    issues.push({ path: 'currencyCode', message: __('para birimi tanımlı değil') })
  let rate = '1'
  if (currency !== LOCAL_CURRENCY) {
    const found = await deps.refs.rate(currency, date)
    if (found) rate = found
    else issues.push({ path: 'currencyCode', message: __('{date} için {currency} kuru yok; önce kuru girin', { date, currency }) })
  }
  const term =
    input.paymentTermId ??
    (info.role === 'customer' ? partner.paymentTermCustomerId : partner.paymentTermSupplierId) ??
    null
  if (input.paymentTermId && !(await deps.refs.paymentTerms()).some((t) => t.id === input.paymentTermId))
    issues.push({ path: 'paymentTermId', message: __('ödeme koşulu bulunamadı') })
  if (input.dueDate && input.dueDate < date) issues.push({ path: 'dueDate', message: __('fatura tarihinden önce olamaz') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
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

/**
 * Asıl faturaya bağlı iadenin başlığı: cari, para birimi ve kur asıl faturanınkidir; böylece iade
 * asıl faturayı kur farkı doğurmadan kapatır. Cari sonradan pasife alınmış olabilir.
 */
async function resolveReturnHeader(
  deps: FinanceDeps,
  ctx: Ctx,
  original: InvoiceRow,
  input: InvoiceInput
): Promise<Awaited<ReturnType<typeof resolveHeader>>> {
  const issues: InputIssue[] = []
  const partner = await deps.partners.get(original.partner_id)
  if (!partner || input.partnerId !== original.partner_id)
    issues.push({ path: 'partnerId', message: __('asıl faturanın carisi olmalı') })
  if (input.currencyCode && input.currencyCode !== original.currency_code)
    issues.push({ path: 'currencyCode', message: __('asıl faturanın para birimi olmalı') })
  const date = input.invoiceDate ?? today(ctx)
  if (date < original.invoice_date)
    issues.push({ path: 'invoiceDate', message: __('asıl fatura tarihinden ({invoice_date}) önce olamaz', { invoice_date: original.invoice_date }) })
  if (input.dueDate && input.dueDate < date) issues.push({ path: 'dueDate', message: __('fatura tarihinden önce olamaz') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return {
    partner: partner!,
    explicitDue: !!input.dueDate,
    header: {
      partner_id: original.partner_id,
      invoice_date: date,
      due_date: input.dueDate ?? date,
      due_date_manual: input.dueDate ? 1 : 0,
      payment_term_id: null,
      currency_code: original.currency_code,
      rate: original.rate,
      supplier_invoice_no: input.supplierInvoiceNo ?? '',
      dispatch_refs: JSON.stringify(input.dispatchRefs ?? []),
      notes: input.notes ?? '',
      address_snapshot: JSON.stringify(partner!.invoiceAddress),
      tax_profile_snapshot: JSON.stringify(partner!.taxProfile),
    },
  }
}

/** `original`: asıl faturaya bağlı iadede vergi oranı asıl faturanın tarihindeki orandır. */
async function computeLines(
  deps: FinanceDeps,
  type: InvoiceType,
  header: Pick<ResolvedHeader, 'currency_code' | 'invoice_date' | 'rate'>,
  partner: PartnerRef,
  lines: readonly BuildLineInput[],
  original?: InvoiceRow
): Promise<BuiltLines> {
  const date = original?.invoice_date ?? header.invoice_date
  const built = await buildLines(
    deps,
    { type, currency: header.currency_code, rate: header.rate, date, partner, copied: !!original },
    lines
  )
  if (built.issues.length) throw new ValidationError(__('Geçersiz girdi'), built.issues)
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

interface CreateOptions {
  readonly type?: InvoiceType
  /** İade edilen asıl fatura ve satırları */
  readonly returnOf?: { readonly invoice: InvoiceRow; readonly lines: readonly BuildLineInput[] }
  readonly source?: InvoiceSourceDto
  readonly idempotencyKey?: string
  readonly edocumentPolicy?: 'auto' | 'skip'
}

/** Taslak fatura açar (elle veya kaynak modül komutuyla; iş kuralı 15: her zaman taslak). */
export async function createInvoice(
  deps: FinanceDeps,
  ctx: Ctx,
  side: Side,
  input: InvoiceInput,
  options: CreateOptions = {}
): Promise<string> {
  const type = options.type ?? side.type
  const original = options.returnOf?.invoice
  const { header, partner, explicitDue } = original
    ? await resolveReturnHeader(deps, ctx, original, input)
    : await resolveHeader(deps, ctx, type, input, options.source?.module === FX_SOURCE.module && options.source.type === FX_SOURCE.type)
  const built = await computeLines(deps, type, header, partner, options.returnOf?.lines ?? input.lines ?? [], original)
  const now = ctx.now().toISOString()
  const row: InvoiceRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: null,
    direction: TYPE_INFO[type].direction,
    type,
    status: 'draft',
    ...header,
    due_date: await dueOf(deps, header, built, explicitDue),
    ...totalsPatch(built, header.currency_code, header.rate),
    return_of_invoice_id: original?.id ?? null,
    source_module: options.source?.module ?? '',
    source_type: options.source?.type ?? '',
    source_id: options.source?.id ?? '',
    idempotency_key: options.idempotencyKey ?? null,
    edocument_policy: options.edocumentPolicy ?? 'auto',
    approval_request_id: null,
    cancel_reason: '',
    posted_at: '',
    posted_by: null,
    cancelled_at: '',
    hold_reason: '',
    hold_at: '',
    hold_by: null,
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
  { requestId: string; documentId: string; decision: 'granted' | 'rejected' | 'withdrawn'; reason?: string },
  void
>('finance.apply-invoice-approval.v1')

/** Aynı belgeyi düzenleyen karşı tarafın aynı yıldaki aynı numaralı faturası ikinci kez kaydedilemez. */
async function assertPartnerNumberFree(deps: FinanceDeps, r: InvoiceRow) {
  const no = r.supplier_invoice_no.trim()
  if (!no || !needsPartnerNumber(r)) return
  const key = (text: string) => text.replace(/\s+/g, '').toLocaleUpperCase('en-US')
  const same = (await deps.t.invoices.find({ partner_id: r.partner_id })).find(
    (x) =>
      x.id !== r.id &&
      (x.status === 'posted' || x.status === 'pending_approval') &&
      (r.type === 'freelance' ? x.type === 'freelance' : x.type === 'purchase' || x.type === 'sale_return') &&
      x.invoice_date.slice(0, 4) === r.invoice_date.slice(0, 4) &&
      key(x.supplier_invoice_no) === key(no)
  )
  if (same)
    throw new ValidationError(
      __('Bu carinin {no} numaralı belgesi zaten kayıtlı ({number}, {invoice_date}).', { no, number: same.number ?? 'onayda', invoice_date: same.invoice_date }),
      [{ path: 'supplierInvoiceNo', message: __('bu numara bu cari için kayıtlı') }]
    )
}

/**
 * Bizim düzenlediğimiz faturada carinin fatura adresi zorunludur (Modül Kitapçığı contacts, iş
 * kuralı 5). Adres kesinleştirme anındaki hâliyle saklanır.
 */
async function issuedAddress(deps: FinanceDeps, r: InvoiceRow): Promise<string | undefined> {
  if (r.type !== 'sale' && r.type !== 'purchase_return') return undefined
  const partner = await deps.partners.get(r.partner_id)
  if (!partner?.hasInvoiceAddress)
    throw new ValidationError(
      __('{name}: fatura adresi yok. Cari kartının Adresler bölümünden fatura adresi ekleyin.', { name: partner?.name ?? __('Cari') }),
      [{ path: 'partnerId', message: __('carinin fatura adresi yok') }]
    )
  return JSON.stringify(partner.invoiceAddress)
}

/** Kaynak modül (sales) faturalanabilir miktarı denetler (iş kuralı 15). */
async function assertSourceAllows(deps: FinanceDeps, ctx: Ctx, r: InvoiceRow) {
  const lines = (await deps.t.invoiceLines.find({ invoice_id: r.id })).filter((l) => l.source_type && l.source_line_id)
  if (!lines.length) return
  const byLine = new Map<string, InvoiceLineRow[]>()
  for (const l of lines) {
    const key = `${l.source_module}|${l.source_type}|${l.source_line_id}`
    byLine.set(key, [...(byLine.get(key) ?? []), l])
  }
  const sum = (rows: readonly InvoiceLineRow[]) => qtyText(rows.reduce((s, l) => s.add(qty(l.qty)), qty('0')))
  const asked = []
  for (const own of byLine.values()) {
    const l = own[0]!
    // Olay kaynak modüle geç ulaşabilir: önceden faturalanan miktar finance kayıtlarından toplanır.
    const others = []
    for (const x of await deps.t.invoiceLines.find({
      source_module: l.source_module,
      source_type: l.source_type,
      source_line_id: l.source_line_id,
    })) {
      if (x.invoice_id === r.id) continue
      const other = await deps.t.invoices.findOne({ id: x.invoice_id })
      if (other?.status === 'posted' && other.type === r.type) others.push(x)
    }
    asked.push({
      source: { module: l.source_module, type: l.source_type, id: l.source_id, lineId: l.source_line_id },
      qty: sum(own),
      invoicedQty: sum(others),
    })
  }
  await ctx.extensions.require(CanPostInvoice, { invoiceId: r.id, type: r.type, lines: asked })
}

async function assertPostable(ctx: Ctx, r: InvoiceRow, side: Side) {
  const lines = await ctx.extensions.check(CanPostOnDate, {
    date: r.invoice_date,
    documentType: side.path === 'invoices' ? 'invoice' : 'vendor_bill',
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
  if (!r) throw new NotFoundError(__('Fatura bulunamadı.'))
  const side = sideOf(r.type)
  const label = TYPE_LABEL[r.type]
  await assertPostable(ctx, r, side)
  await assertPartnerNumberFree(deps, r)
  await assertSourceAllows(deps, ctx, r)
  const fx = isFxInvoice(r) ? await fxDifferenceFor(deps, r) : undefined
  const address = await issuedAddress(deps, r)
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
      ...(address ? { address_snapshot: address } : {}),
      residual: r.payable,
      approval_request_id: null,
      posted_at: now,
      posted_by: ctx.principal?.userId ?? null,
      updated_at: now,
    }
  )
  const entry: LedgerRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    partner_id: r.partner_id,
    date: r.invoice_date,
    due_date: dueDate,
    doc_type: 'invoice',
    doc_id: r.id,
    doc_no: number,
    description: `${label} ${number}${r.supplier_invoice_no ? ` (${r.supplier_invoice_no})` : ''}`,
    ...ledgerAmounts(r.type, r.payable_local),
    currency_code: r.currency_code,
    // Kur farkı faturasının parası dövizle birlikte alınıp verilmiştir; açık kalem oluşturmaz.
    amount_currency: fx ? '0.00' : r.payable,
    rate: r.rate,
    residual: fx ? '0.00' : r.payable,
    is_opening: 0,
    instrument_id: null,
    created_at: now,
  }
  await deps.t.ledger.insert(entry)
  if (fx) await applyFxInvoice(deps, ctx, r, fx)
  else if (r.return_of_invoice_id) await settleReturn(deps, ctx, entry, r.return_of_invoice_id)
  else if ((await loadSettings(deps)).autoReconcile) await settleSource(deps, ctx, entry, r)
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
    returnOfInvoiceId: r.return_of_invoice_id,
    source: r.source_type ? { module: r.source_module, type: r.source_type, id: r.source_id } : null,
    ...(fx ? { partnerRole: fx.partner_role } : {}),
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
  await ctx.activity.note(INVOICE_RESOURCE, r.id, sourceText('{label} kesinleşti: {number}.', { label, number }))
  if (r.return_of_invoice_id)
    await ctx.activity.note(INVOICE_RESOURCE, r.return_of_invoice_id, sourceText('İade faturası kesinleşti: {number}.', { number }))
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

const STATUS: Record<string, string> = translated({
  draft: 'Taslak',
  pending_approval: 'Onayda',
  posted: 'Kesinleşti',
  cancelled: 'İptal',
})
const PAYMENT: Record<string, string> = translated({ unpaid: 'Ödenmedi', partial: 'Kısmi', paid: 'Kapandı' })

async function listOf(deps: FinanceDeps, side: Side, input: InvoiceFilter | undefined) {
  const where = {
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
  return rows
    .filter((r) => inSide(side, r) && !(input?.excludeReturns && isReturn(r.type)))
    .map((r) => toInvoice(r, names))
}

function sideQueries(
  deps: FinanceDeps,
  side: Side,
  q: {
    list: QueryDefinition<InvoiceFilter, InvoiceDto[]>
    page: QueryDefinition<InvoiceFilter & { grid: PageRequest }, PageResult<InvoiceDto>>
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
  const page: QueryHandlerRegistration<InvoiceFilter & { grid: PageRequest }, PageResult<InvoiceDto>> = {
    query: q.page,
    access,
    async handle(input, ctx) {
      const found = await tablePage<InvoiceRow>(
        deps.t.invoices,
        {
          // Açık: kesinleşmemiş ya da kalan tutarı olan fatura
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(INVOICE_RESOURCE) } }], open: [{ status: { in: ['draft', 'pending_approval'] } }, { status: 'posted', residual: { notIn: ZERO } }] },
          where: {
            ...(input.partnerId ? { partner_id: input.partnerId } : {}),
            ...(input.status ? { status: input.status } : {}),
            type: { in: typesOf(side).filter((t) => (!input.type || t === input.type) && !(input.excludeReturns && isReturn(t))) },
          },
          orderBy: [
            ['invoice_date', 'desc'],
            ['created_at', 'desc'],
          ],
        },
        readPageRequest(new InputReader(input)),
        { number: 'number', supplierNo: 'supplier_invoice_no', ...partnerSearch(deps) }
      )
      const names = await partnerNames(deps, found.rows.map((r) => r.partner_id))
      return { ...found, rows: found.rows.map((r) => toInvoice(r, names)) }
    },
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
        deps.t.invoices.find({ source_type: input.type, source_id: input.id }),
        partnerNames(deps),
      ])
      return rows.filter((r) => inSide(side, r)).map((r) => toInvoice(r, names))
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
      const received = side.path === 'bills' || input?.type === side.returnType
      return {
        columns: [
          { key: 'number', label: __('Fatura no') },
          { key: 'type', label: __('Tür') },
          { key: 'date', label: __('Tarih') },
          { key: 'due', label: __('Vade') },
          { key: 'partner_code', label: __('Cari kodu') },
          { key: 'partner', label: __('Cari') },
          ...(received ? [{ key: 'supplier_no', label: __('Karşı taraf fatura no') }] : []),
          { key: 'status', label: __('Durum') },
          { key: 'payment', label: __('Ödeme') },
          { key: 'currency', label: __('Para birimi') },
          { key: 'subtotal', label: __('Matrah') },
          { key: 'tax', label: __('Vergi') },
          { key: 'withholding', label: __('Tevkifat') },
          { key: 'total', label: __('Toplam') },
          { key: 'payable', label: __('Ödenecek') },
          { key: 'payable_local', label: __('Ödenecek (yerel)') },
          { key: 'residual', label: __('Kalan') },
        ],
        rows: rows.map((r) => ({
          number: r.number,
          type: TYPE_LABEL[r.type],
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
  return [list, page, get, bySource, exportList]
}

export function invoiceQueryHandlers(deps: FinanceDeps) {
  const lookups = (direction: Direction): QueryHandlerRegistration<Record<string, never>, InvoiceLookupsDto> => ({
    query: direction === 'out' ? GetInvoiceLookups : GetVendorBillLookups,
    access: { permission: direction === 'out' ? 'finance.invoice.read' : 'finance.vendor-bill.read' },
    async handle() {
      const product = deps.modules.has('product')
      const scope = direction === 'out' ? 'sale' : 'purchase'
      const [partners, variants, units, currencies, paymentTerms, taxes, withholdings, exemptions] = await Promise.all([
        deps.partners.list(direction === 'out' ? 'customer' : 'supplier'),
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
  })
  return [
    ...sideQueries(deps, SIDES.sales, {
      list: ListInvoices,
      page: PageInvoices,
      get: GetInvoice,
      bySource: ListInvoicesBySource,
      export: ExportInvoices,
    }),
    ...sideQueries(deps, SIDES.purchase, {
      list: ListVendorBills,
      page: PageVendorBills,
      get: GetVendorBill,
      bySource: ListVendorBillsBySource,
      export: ExportVendorBills,
    }),
    sourceReturnQuery(deps, SIDES.sales, GetSourceReturn),
    sourceReturnQuery(deps, SIDES.purchase, GetVendorSourceReturn),
    lookups('out'),
    lookups('in'),
  ]
}

// --- Komutlar -----------------------------------------------------------------------------------

type Ref = { id: string; version: number }

/** Taslağın satırlarını yeniden hesaplayıp yazar; vade ve toplamlar birlikte güncellenir. */
async function replaceLines(
  deps: FinanceDeps,
  ctx: Ctx,
  r: InvoiceRow,
  version: number,
  lines: readonly BuildLineInput[],
  original?: InvoiceRow
) {
  const partner = await deps.partners.get(r.partner_id)
  if (!partner) throw new ValidationError(__('Faturanın carisi bulunamadı.'), [])
  const built = await computeLines(deps, r.type, r, partner, lines, original)
  await deps.t.invoices.updateVersioned({ id: r.id }, version, {
    due_date: await dueOf(deps, r, built, r.due_date_manual === 1),
    ...totalsPatch(built, r.currency_code, r.rate),
    updated_at: ctx.now().toISOString(),
  })
  await writeLines(deps, ctx, r.id, built)
  ctx.audit.resource(INVOICE_RESOURCE, r.id, { lines: { after: built.lines.length } })
}

/**
 * Bize gelen faturada karşı tarafın belge numarası zorunludur. Şahıs müşterinin iadesinde fatura
 * düzenlenmediği için numara aranmaz.
 */
function needsPartnerNumber(r: InvoiceRow): boolean {
  if (r.type === 'purchase' || r.type === 'freelance') return true
  return r.type === 'sale_return' && json<{ kind?: string }>(r.tax_profile_snapshot, {}).kind === 'company'
}

/** Asıl faturadan iade taslağı; `source` verilmezse asıl faturanın kaynak bağı taşınır. */
async function openReturn(
  deps: FinanceDeps,
  ctx: Ctx,
  side: Side,
  origin: ReturnOrigin,
  input: { invoiceDate?: string; notes?: string; lines?: readonly ReturnLineInput[]; source?: InvoiceSourceDto }
): Promise<string> {
  const original = origin.invoice
  const lines = await buildReturnLines(deps, origin, input.lines)
  const source =
    input.source ??
    (original.source_type
      ? { module: original.source_module, type: original.source_type, id: original.source_id }
      : undefined)
  const id = await createInvoice(
    deps,
    ctx,
    side,
    {
      partnerId: original.partner_id,
      ...(input.invoiceDate ? { invoiceDate: input.invoiceDate } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
    },
    { type: side.returnType, returnOf: { invoice: original, lines }, ...(source ? { source } : {}) }
  )
  await ctx.activity.note(INVOICE_RESOURCE, id, sourceText('{number} faturasından iade taslağı açıldı.', { number: original.number }))
  return id
}

const isOpen = (r: InvoiceRow) => r.status === 'draft' || r.status === 'pending_approval'

function readSourceReturn(input: unknown): SourceReturnInput & { notes?: string } {
  const r = new InputReader(input)
  const source = readSource(r)
  const order = readSource(r, 'order')
  const lines = readSourceReturnLines(r, (input as { lines?: unknown } | null)?.lines)
  const notes = r.text('notes', { max: 2000 })
  r.done()
  return { source, order, lines, ...(notes ? { notes } : {}) }
}

function sourceReturnQuery(
  deps: FinanceDeps,
  side: Side,
  query: QueryDefinition<SourceReturnInput, SourceReturnDto>
): QueryHandlerRegistration<SourceReturnInput, SourceReturnDto> {
  return {
    query,
    access: { permission: side.perms.read },
    validate: readSourceReturn,
    async handle(input) {
      const plan = await planSourceReturn(deps, side, input)
      return { invoices: plan.invoices.map(toRef), canCreate: !plan.invoices.some(isOpen) && plan.parts.length > 0 }
    },
  }
}

/** Kaynak iade belgesinden iade taslakları; belgenin açık taslağı varken yenisi açılmaz. */
function sourceReturnCommand(
  deps: FinanceDeps,
  side: Side,
  command: CommandDefinition<SourceReturnInput & { notes?: string }, SourceReturnResult>
): CommandHandlerRegistration<SourceReturnInput & { notes?: string }, SourceReturnResult> {
  return {
    command,
    access: { permission: side.perms.create },
    validate: readSourceReturn,
    async handle(input, ctx) {
      const plan = await planSourceReturn(deps, side, input, true)
      const open = plan.invoices.filter(isOpen)
      if (open.length) return { invoiceIds: open.map((r) => r.id), created: false }
      if (!plan.pending) throw new DomainError(__('İade miktarının tamamı için iade faturası zaten açılmış.'))
      if (!plan.parts.length)
        throw new DomainError(
          __('İade edilecek kesinleşmiş fatura yok: iade edilen miktar henüz faturalanmamış, faturası kesinleşmemiş ya da faturadaki birim farklı.')
        )
      const invoiceIds: string[] = []
      for (const { origin, lines } of plan.parts)
        invoiceIds.push(
          await openReturn(deps, ctx, side, origin, {
            lines,
            source: input.source,
            ...(input.notes ? { notes: input.notes } : {}),
          })
        )
      return { invoiceIds, created: true }
    },
  }
}

type CreateInput = InvoiceInput & { isReturn?: boolean; document?: PurchaseDocumentDto }

function sideCommands(
  deps: FinanceDeps,
  side: Side,
  c: {
    create: CommandDefinition<CreateInput, InvoiceDetailDto>
    update: CommandDefinition<InvoiceInput & Ref, InvoiceDetailDto>
    lines: CommandDefinition<Ref & { lines: readonly InvoiceLineInput[] }, InvoiceDetailDto>
    post: CommandDefinition<Ref, InvoiceDetailDto>
    cancel: CommandDefinition<Ref & { reason: string }, InvoiceDetailDto>
    remove: CommandDefinition<{ id: string }, void>
    createReturn: CommandDefinition<CreateReturnInput, InvoiceDetailDto>
    returnLines: CommandDefinition<Ref & { lines: readonly ReturnLineInput[] }, InvoiceDetailDto>
  }
) {
  const p = (permission: string) => ({ permission })
  const create: CommandHandlerRegistration<CreateInput, InvoiceDetailDto> = {
    command: c.create,
    access: p(side.perms.create),
    validate(input) {
      const r = new InputReader(input)
      const v = readHeader(r, input, true)
      const isReturn = r.bool('isReturn') ?? false
      const text = side.documents.length ? r.text('document') : undefined
      const document = side.documents.find((d) => d === text)
      if (text && !document) r.issues.push({ path: 'document', message: __('freelance veya expense_slip') })
      if (document && isReturn) r.issues.push({ path: 'document', message: __('iade ile birlikte seçilemez') })
      r.done()
      return { ...v, isReturn, ...(document ? { document } : {}) }
    },
    async handle(input, ctx) {
      const type = input.isReturn ? side.returnType : (input.document ?? side.type)
      return invoiceDetail(deps, side, await createInvoice(deps, ctx, side, input, { type }))
    },
  }

  /** Asıl faturadan iade taslağı: satırlar asıl faturadan kopyalanır, asıl fatura kilitlenir. */
  const createReturn: CommandHandlerRegistration<CreateReturnInput, InvoiceDetailDto> = {
    command: c.createReturn,
    access: p(side.perms.create),
    validate(input) {
      const r = new InputReader(input)
      const invoiceId = r.text('invoiceId', { required: true, pattern: ID }) ?? ''
      const invoiceDate = r.text('invoiceDate', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      const lines = readReturnLines(r, (input as { lines?: unknown } | null)?.lines)
      r.done()
      return { invoiceId, ...(invoiceDate ? { invoiceDate } : {}), ...(lines ? { lines } : {}) }
    },
    async handle(input, ctx) {
      const original = await loadInvoice(deps, side, input.invoiceId, true)
      if (side.documents.some((d) => d === original.type))
        throw new DomainError(__('{type} için iade faturası açılmaz; belgeyi iptal edin.', { type: TYPE_LABEL[original.type] }))
      if (original.type !== side.type) throw new DomainError(__('İade faturasından iade açılamaz; iadeyi iptal edin.'))
      if (original.status !== 'posted') throw new ConflictError(__('Yalnızca kesinleşmiş faturadan iade açılır.'))
      const origin = await loadOrigin(deps, original.id)
      const id = await openReturn(deps, ctx, side, origin, input)
      return invoiceDetail(deps, side, id)
    },
  }

  const saveReturnLines: CommandHandlerRegistration<Ref & { lines: readonly ReturnLineInput[] }, InvoiceDetailDto> = {
    command: c.returnLines,
    access: p(side.perms.update),
    validate: (input) =>
      ref(input, (r) => ({
        lines: readReturnLines(r, (input as { lines?: unknown } | null)?.lines) ?? [],
      })) as Ref & { lines: readonly ReturnLineInput[] },
    async handle(input, ctx) {
      const r = await loadInvoice(deps, side, input.id, true)
      if (r.status !== 'draft') throw new ConflictError(__('Yalnızca taslak iadenin miktarları değiştirilebilir.'))
      if (!r.return_of_invoice_id) throw new DomainError(__('Bu iade bir faturaya bağlı değil; satırlarını elle girin.'))
      const origin = await loadOrigin(deps, r.return_of_invoice_id, true)
      const lines = await buildReturnLines(deps, origin, input.lines, r.id)
      await replaceLines(deps, ctx, r, input.version, lines, origin.invoice)
      return invoiceDetail(deps, side, r.id)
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
        throw new ConflictError(__('Kesinleşmiş fatura değiştirilemez; düzeltme için iptal veya iade faturası kullanın.'))
      const original = before.return_of_invoice_id
        ? (await loadOrigin(deps, before.return_of_invoice_id)).invoice
        : undefined
      const { header, partner, explicitDue } = original
        ? await resolveReturnHeader(deps, ctx, original, input)
        : await resolveHeader(deps, ctx, before.type, input, isFxInvoice(before))
      const current = await invoiceLines(deps, before.id)
      const built = await computeLines(deps, before.type, header, partner, current.map(lineInput), original).catch(
        (error: unknown) => {
          if (error instanceof ValidationError)
            throw new ValidationError(__('Satırlar yeni başlıkla hesaplanamadı; satırları düzeltin.'), error.issues)
          throw error
        }
      )
      await deps.t.invoices.updateVersioned({ id: before.id }, input.version, {
        ...header,
        // Formda sevk bilgisi yoktur: gönderilmeyen alan silinmez.
        ...(input.dispatchRefs ? {} : { dispatch_refs: before.dispatch_refs }),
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
        throw new ConflictError(__('Kesinleşmiş fatura değiştirilemez; düzeltme için iptal veya iade faturası kullanın.'))
      if (r.return_of_invoice_id)
        throw new DomainError(__('Asıl faturaya bağlı iadede satır eklenmez; yalnızca iade miktarları değiştirilir.'))
      await replaceLines(deps, ctx, r, input.version, input.lines)
      return invoiceDetail(deps, side, r.id)
    },
  }

  const post: CommandHandlerRegistration<Ref, InvoiceDetailDto> = {
    command: c.post,
    access: p(side.perms.post),
    validate: (input) => ref(input),
    async handle(input, ctx) {
      const r = await loadInvoice(deps, side, input.id, true)
      if (r.status !== 'draft') throw new ConflictError(__('Yalnızca taslak fatura kesinleştirilebilir.'))
      if ((await deps.t.invoiceLines.count({ invoice_id: r.id })) === 0)
        throw new ValidationError(__('Satırı olmayan fatura kesinleştirilemez.'), [])
      if (Number(r.total) <= 0) throw new ValidationError(__('Tutarı sıfır olan fatura kesinleştirilemez.'), [])
      if (needsPartnerNumber(r) && !r.supplier_invoice_no)
        throw new ValidationError(__('Geçersiz girdi'), [
          {
            path: 'supplierInvoiceNo',
            message: __('{type} numarası zorunlu', { type: r.type === 'freelance' ? 'makbuz' : r.type === 'purchase' ? __('tedarikçinin fatura') : __('müşterinin iade fatura') }),
          },
        ])
      await assertPostable(ctx, r, side)
      await assertPartnerNumberFree(deps, r)
      await assertSourceAllows(deps, ctx, r)
      await issuedAddress(deps, r)
      await deps.t.invoices.updateVersioned({ id: r.id }, input.version, { updated_at: ctx.now().toISOString() })
      // Onay kuralı varsa onaya düşer (sistem işlemleri onaysız geçer).
      const opened = ctx.principal?.userId
        ? await deps.approvals.request({
            documentType: side.approval,
            documentId: r.id,
            documentNo: __('{type} taslağı', { type: TYPE_LABEL[r.type] }),
            title: `${TYPE_LABEL[r.type]}: ${r.total} ${r.currency_code}`,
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
        await ctx.activity.note(INVOICE_RESOURCE, r.id, sourceText('Fatura onaya gönderildi ({no}).', { no: opened.no }))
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
      if (r.status !== 'posted') throw new ConflictError(__('Yalnızca kesinleşmiş fatura iptal edilebilir.'))
      await requireCancelDates(ctx, {
        date: r.invoice_date,
        type: side.path === 'invoices' ? 'invoice' : 'vendor_bill',
        id: r.id,
      })
      const fx = isFxInvoice(r)
      const blocker = fx ? undefined : cancelBlocker(r.payable, r.residual)
      if (blocker) throw new DomainError(blocker)
      const returns = isReturn(r.type) ? [] : await activeReturns(deps, r.id)
      if (returns.length)
        throw new DomainError(
          __('Faturanın iadesi var ({number}); önce iadeyi iptal edin veya silin.', { number: returns.map((x) => x.number ?? 'taslak').join(', ') })
        )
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
        description: `${TYPE_LABEL[r.type]} ${r.number} iptali: ${input.reason}`,
        ...ledgerAmounts(r.type, r.payable_local, true),
        currency_code: r.currency_code,
        amount_currency: fx ? '0.00' : r.payable,
        rate: r.rate,
        residual: '0.00',
        is_opening: 0,
    instrument_id: null,
        created_at: now,
      })
      if (fx) await restoreFxDifference(deps, ctx, r)
      ctx.publish(InvoiceCancelledV1, {
        invoiceId: r.id,
        invoiceNo: r.number ?? '',
        direction: r.direction,
        type: r.type,
        partnerId: r.partner_id,
        reason: input.reason,
        date,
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
        throw new ConflictError(__('Yalnızca taslak fatura silinebilir; kesinleşmiş fatura iptal edilir.'))
      await deps.t.invoiceLines.delete({ invoice_id: r.id })
      await deps.t.invoiceTaxes.delete({ invoice_id: r.id })
      await deps.t.installments.delete({ invoice_id: r.id })
      await deps.t.invoices.delete({ id: r.id })
      ctx.publish(InvoiceDraftDeletedV1, {
        invoiceId: r.id,
        source: r.source_type ? { module: r.source_module, type: r.source_type, id: r.source_id } : null,
      })
      ctx.audit.resource(INVOICE_RESOURCE, r.id, { status: { before: r.status } })
    },
  }

  return [create, createReturn, update, saveLines, saveReturnLines, post, cancel, remove]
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
      const edocumentPolicy = r.text('edocumentPolicy', { pattern: /^(auto|skip)$/ })
      const isReturn = r.bool('isReturn') ?? false
      if (!head.lines?.length) r.issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
      r.done()
      return { ...head, source, idempotencyKey, ...(edocumentPolicy ? { edocumentPolicy } : {}), ...(isReturn ? { isReturn } : {}) } as unknown as I
    },
    async handle(input, ctx) {
      const existing = await deps.t.invoices.findOne({ idempotency_key: input.idempotencyKey })
      if (existing) {
        if (!inSide(side, existing) || existing.source_id !== input.source.id)
          throw new ConflictError(__('Bu idempotency anahtarı başka bir belge için kullanılmış.'))
        return invoiceDetail(deps, side, existing.id)
      }
      const id = await createInvoice(deps, ctx, side, input as InvoiceInput, {
        source: input.source,
        idempotencyKey: input.idempotencyKey,
        ...('edocumentPolicy' in input && input.edocumentPolicy ? { edocumentPolicy: input.edocumentPolicy } : {}),
        ...('isReturn' in input && input.isReturn ? { type: side.returnType } : {}),
      })
      await ctx.activity.note(INVOICE_RESOURCE, id, sourceText('{type} belgesinden taslak açıldı.', { type: input.source.type }))
      return invoiceDetail(deps, side, id)
    },
  }
}

export function invoiceCommandHandlers(deps: FinanceDeps) {
  const applyApproval: CommandHandlerRegistration<
    { requestId: string; documentId: string; decision: 'granted' | 'rejected' | 'withdrawn'; reason?: string },
    void
  > = {
    command: ApplyInvoiceApproval,
    access: RECORD,
    async handle(input, ctx) {
      const r = await deps.t.invoices.lockForUpdate({ id: input.documentId })
      if (!r || r.status !== 'pending_approval' || r.approval_request_id !== input.requestId) return
      await deps.t.invoices.updateVersioned({ id: r.id }, r.version, { updated_at: ctx.now().toISOString() })
      if (input.decision !== 'granted') {
        const withdrawn = input.decision === 'withdrawn'
        await deps.t.invoices.update(
          { id: r.id },
          { status: 'draft', approval_request_id: null, updated_at: ctx.now().toISOString() }
        )
        await ctx.activity.note(
          INVOICE_RESOURCE,
          r.id,
          `${withdrawn ? sourceText('Onay talebi geri çekildi; fatura taslağa döndü.') : sourceText('Onay reddedildi:')} ${input.reason ?? ''}`.trim()
        )
        ctx.audit.resource(INVOICE_RESOURCE, r.id, { status: { before: r.status, after: 'draft' } })
        if (!withdrawn) await notifyCreator(ctx, r, sourceText('Fatura onayı reddedildi'), input.reason)
        return
      }
      try {
        await markPosted(deps, ctx, r.id)
      } catch (error) {
        if (!(error instanceof DomainError || error instanceof ValidationError || error instanceof AuthorizationError))
          throw error
        await deps.t.invoices.update({ id: r.id }, { status: 'draft', approval_request_id: null })
        await ctx.activity.note(INVOICE_RESOURCE, r.id, sourceText('{message} Fatura taslağa döndü.', { message: error.message }))
        await notifyCreator(ctx, r, sourceText('Fatura kesinleştirilemedi'), error.message)
        return
      }
      await notifyCreator(ctx, r, sourceText('Fatura onaylandı ve kesinleşti'))
    },
  }
  return [
    ...sideCommands(deps, SIDES.sales, {
      create: CreateInvoice,
      update: UpdateInvoice,
      lines: SaveInvoiceLines,
      post: PostInvoice,
      cancel: CancelInvoice,
      remove: DeleteInvoice,
      createReturn: CreateReturnInvoice,
      returnLines: SaveReturnLines,
    }),
    ...sideCommands(deps, SIDES.purchase, {
      create: CreateVendorBill,
      update: UpdateVendorBill,
      lines: SaveVendorBillLines,
      post: PostVendorBill,
      cancel: CancelVendorBill,
      remove: DeleteVendorBill,
      createReturn: CreateVendorReturnInvoice,
      returnLines: SaveVendorReturnLines,
    }),
    draftCommand(deps, SIDES.sales, CreateInvoiceDraft),
    draftCommand(deps, SIDES.purchase, CreateVendorBillDraft),
    sourceReturnCommand(deps, SIDES.sales, CreateSourceReturnInvoices),
    sourceReturnCommand(deps, SIDES.purchase, CreateVendorSourceReturnInvoices),
    applyApproval,
  ]
}
