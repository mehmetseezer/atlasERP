/**
 * Fatura ekranları (Modül Kitapçığı finance, "Ekranlar ve menü · Faturalar"): satış ve alış
 * faturası listesi, kayıt (kimlik bandı, Genel, Satırlar, vergi dökümü, toplamlar, bağlam paneli:
 * cari bakiye ve kaynak belge) ve süreç düğmeleri. Satış ve satın alma tarafı aynı denetleyiciyi
 * paylaşır; iade faturası, tarafının kayıt ekranını kullanır ve ortak "İade faturaları" listesindedir.
 */
import { __, translated, currentLocale, decimalText } from '@atlas/kernel'
import { localDate, respond, toCsv, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelInvoice,
  CancelVendorBill,
  CreateInvoice,
  CreateReturnInvoice,
  CreateVendorBill,
  CreateVendorReturnInvoice,
  DeleteInvoice,
  DeleteVendorBill,
  ExportInvoices,
  ExportVendorBills,
  GetInvoice,
  GetInvoiceLookups,
  GetVendorBillLookups,
  GetPartnerAccount,
  GetPartnerBalance,
  GetVendorBill,
  HoldVendorBill,
  InvoicePanel,
  ListInvoices,
  ListVendorBills,
  PostInvoice,
  PostVendorBill,
  ReleaseVendorBill,
  SaveInvoiceLines,
  SaveReturnLines,
  SaveVendorBillLines,
  SaveVendorReturnLines,
  UpdateInvoice,
  UpdateVendorBill,
  PageInvoices,
  PageVendorBills,
  type InvoiceDetailDto,
  type InvoiceDto,
  type InvoiceInput,
  type InvoiceLineDto,
  type InvoiceLineInput,
  type InvoiceTypeDto,
  type PurchaseDocumentDto,
  type PartnerBalanceDto,
} from '../../../contracts/index.ts'
import { costKindOptions, sourceLabel } from '../accounts.ts'
import { settlementRows } from '../settlements.ts'
import { invoiceView } from '../signals.ts'
import { dmy, formFailure, rateLabel, str, trMoney, trPrice, trQty, type FormFailure } from '../form-errors.ts'

export const INVOICE_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  pending_approval: { text: 'Onayda', variant: 'warning' },
  posted: { text: 'Kesinleşti', variant: 'info' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const PAYMENT: Record<string, { text: string; variant: string }> = translated({
  unpaid: { text: 'Açık', variant: 'warning' },
  partial: { text: 'Kısmi kapandı', variant: 'info' },
  paid: { text: 'Kapandı', variant: 'success' },
})
const TAX_TYPE: Record<string, string> = translated({
  vat: 'KDV',
  communication: 'ÖİV',
  accommodation: 'Konaklama vergisi',
  special_consumption: 'ÖTV',
  stamp: 'Damga vergisi',
  income_withholding: 'Stopaj',
})

export const RETURN_TYPES = translated({
  sale_return: { text: 'Satış iadesi', single: 'Satış iade faturası', route: 'invoices' },
  purchase_return: { text: 'Alış iadesi', single: 'Alış iade faturası', route: 'bills' },
} as const)

/** Alış tarafında elle açılan özel belgeler: stopaj satırda ayrı seçilir. */
const DOCUMENTS = translated({
  freelance: { single: 'Serbest meslek makbuzu', numberLabel: 'Makbuz no', stopaj: true, vat: true },
  expense_slip: { single: 'Gider pusulası', numberLabel: '', stopaj: true, vat: false },
} as const)
const documentOf = (type: string | undefined) => DOCUMENTS[type as keyof typeof DOCUMENTS] as (typeof DOCUMENTS)[keyof typeof DOCUMENTS] | undefined

/** Tarafa göre komutlar, izinler, rotalar ve metinler. */
const KINDS = translated({
  sales: {
    type: 'sale',
    returnType: 'sale_return',
    lookups: GetInvoiceLookups,
    route: 'invoices',
    plural: 'Satış faturaları',
    single: 'Satış faturası',
    partner: 'Müşteri',
    list: ListInvoices,
    page: PageInvoices,
    get: GetInvoice,
    export: ExportInvoices,
    create: CreateInvoice,
    update: UpdateInvoice,
    lines: SaveInvoiceLines,
    createReturn: CreateReturnInvoice,
    returnLines: SaveReturnLines,
    post: PostInvoice,
    cancel: CancelInvoice,
    remove: DeleteInvoice,
    perm: {
      create: 'finance.invoice.create',
      update: 'finance.invoice.update',
      delete: 'finance.invoice.delete',
      post: 'finance.invoice.post',
      cancel: 'finance.invoice.cancel',
      export: 'finance.invoice.export',
    },
    file: 'satis-faturalari',
  },
  purchase: {
    type: 'purchase',
    returnType: 'purchase_return',
    lookups: GetVendorBillLookups,
    route: 'bills',
    plural: 'Alış faturaları',
    single: 'Alış faturası',
    partner: 'Tedarikçi',
    list: ListVendorBills,
    page: PageVendorBills,
    get: GetVendorBill,
    export: ExportVendorBills,
    create: CreateVendorBill,
    update: UpdateVendorBill,
    lines: SaveVendorBillLines,
    createReturn: CreateVendorReturnInvoice,
    returnLines: SaveVendorReturnLines,
    post: PostVendorBill,
    cancel: CancelVendorBill,
    remove: DeleteVendorBill,
    perm: {
      create: 'finance.vendor-bill.create',
      update: 'finance.vendor-bill.create',
      delete: 'finance.vendor-bill.create',
      post: 'finance.vendor-bill.post',
      cancel: 'finance.vendor-bill.cancel',
      export: 'finance.vendor-bill.read',
    },
    file: 'alis-faturalari',
  },
} as const)

type Kind = (typeof KINDS)[keyof typeof KINDS]
type Values = Record<string, string>

const HEADER_KEYS = [
  'partnerId',
  'invoiceDate',
  'dueDate',
  'currencyCode',
  'paymentTermId',
  'supplierInvoiceNo',
  'notes',
] as const
const LINE_KEYS = [
  'variantId',
  'description',
  'qty',
  'uomCode',
  'unitPrice',
  'discount',
  'taxId',
  'stopajId',
  'withholdingCode',
  'exemptionCode',
  'accountRole',
]

const headerValues = (ctx: HttpRequestContext): Values =>
  Object.fromEntries(HEADER_KEYS.map((key) => [key, str(ctx.body[key])]))

/** Boş alanlar gönderilmez: komut varsayılanı cari kartından alır. */
function headerInput(v: Values): InvoiceInput {
  const out: Record<string, string> = { partnerId: v.partnerId ?? '' }
  for (const key of HEADER_KEYS) if (key !== 'partnerId' && v[key]) out[key] = v[key].replace(',', '.')
  if (v.notes) out.notes = v.notes
  return out as unknown as InvoiceInput
}

const valuesOf = (d: InvoiceDetailDto): Values => ({
  partnerId: d.partnerId,
  invoiceDate: d.invoiceDate,
  dueDate: d.dueDateManual ? d.dueDate : '',
  currencyCode: d.currencyCode,
  paymentTermId: d.paymentTermId ?? '',
  supplierInvoiceNo: d.supplierInvoiceNo,
  notes: d.notes,
})

/** Kayıtlı satırı komut girdisine çevirir (satır listesi her işlemde bütün gönderilir). */
const asInput = (l: InvoiceLineDto): InvoiceLineInput => ({
  ...(l.variantId ? { variantId: l.variantId } : {}),
  description: l.description,
  qty: l.qty,
  uomCode: l.uomCode,
  unitPrice: l.unitPrice,
  discount: l.discountRate,
  taxIds: l.taxIds,
  ...(l.withholdingCode ? { withholdingCode: l.withholdingCode } : {}),
  ...(l.exemptionCode ? { exemptionCode: l.exemptionCode } : {}),
  accountRole: l.accountRole,
  ...(l.source ? { source: l.source } : {}),
})

interface FormExtra {
  failure?: FormFailure
  line?: { values: Values; failure: FormFailure }
  saved?: string
  /** Hatalı iade miktarı girişi (asıl satır → girilen) */
  returnQty?: Values
}

/** İade ekranının metinleri: liste ortak, kayıt tarafın ekranıdır. */
function screenOf(k: Kind, returning: boolean, type?: string) {
  const document = documentOf(type)
  const direction = returning === (k.type === 'sale') ? 'in' : 'out'
  return {
    direction,
    returning,
    partner: k.partner,
    single: returning ? RETURN_TYPES[k.returnType].single : (document?.single ?? k.single),
    plural: returning ? __('İade faturaları') : k.plural,
    // Bize gelen faturada (alış, satış iadesi) karşı tarafın belge numarası girilir.
    numberLabel: direction === 'out' ? '' : returning ? __('Müşterinin iade faturası no') : (document?.numberLabel ?? __('Tedarikçi fatura no')),
    stopaj: !!document,
    vat: document?.vat ?? true,
    // Alacağımız olan belge tahsil edilir, borcumuz olan ödenir.
    payLabel: direction === 'out' ? __('Tahsil edilecek') : __('Ödenecek'),
  }
}

const badges = (d: InvoiceDto) => ({
  badge: INVOICE_STATUS[d.status] ?? { text: d.status, variant: 'neutral' },
  payment: d.holdReason ? { text: __('Ödemesi durduruldu'), variant: 'warning' } : d.paymentState ? PAYMENT[d.paymentState] : null,
})
const listStatus = (ctx: HttpRequestContext) => {
  const status = str(ctx.query.status)
  return INVOICE_STATUS[status] ? (status as InvoiceDto['status']) : undefined
}


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'partner', label: 'Cari' },
  { value: 'partnerCode', label: 'Cari kodu' },
  { value: 'supplierNo', label: 'Tedarikçi fatura no' },
])
export function invoiceController(side: 'sales' | 'purchase') {
  const k: Kind = KINDS[side]
  const url = (ctx: HttpRequestContext, name: string, params?: Record<string, string>) =>
    ctx.url(`${k.route}.${name}`, params)
  const load = (ctx: HttpRequestContext) => ctx.queries.ask(k.get, { id: ctx.params.id! })
  const show = (ctx: HttpRequestContext, id: string, saved = '') =>
    respond.redirect(`${url(ctx, 'show', { id })}${saved ? `?saved=${saved}` : ''}`)

  /** Alış listesinde belge türü süzgeci */
  const listType = (ctx: HttpRequestContext) => {
    const type = str(ctx.query.type)
    return side === 'purchase' && (type === k.type || documentOf(type)) ? (type as InvoiceTypeDto) : undefined
  }

  async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
    const status = listStatus(ctx) ?? ''
    const type = listType(ctx)
    const grid = pageRequest(ctx.query, FIELDS)
    const [page, canCreate, canExport] = await Promise.all([
      ctx.queries.ask(k.page, { ...(type ? { type } : { excludeReturns: true }), ...(status ? { status } : {}), grid }),
      ctx.can(k.perm.create),
      ctx.can(k.perm.export),
    ])
    return respond.view('finance::invoices/index', {
      k: screenOf(k, false),
      status,
      statusLabel: status ? INVOICE_STATUS[status]!.text : '',
      canCreate,
      canExport,
      ...pageGrid(grid, page, FIELDS, (d) => ({
        id: d.id,
        number: d.number || __('Taslak'),
        partner: d.partnerName || d.partnerId,
        partnerCode: d.partnerCode,
        supplierNo: d.supplierInvoiceNo,
        type: documentOf(d.type)?.single ?? '',
        date: dmy(d.invoiceDate),
        due: dmy(d.dueDate),
        total: `${trMoney(d.totals.payable)} ${d.currencyCode}`,
        residual: d.status === 'posted' ? `${trMoney(d.residual)} ${d.currencyCode}` : '–',
        ...badges(d),
      })),
      typeFilters:
        side === 'purchase'
          ? [{ value: k.type as string, text: k.plural }, ...Object.entries(DOCUMENTS).map(([value, d]) => ({ value, text: d.single }))].map((t) => ({
              ...t,
              href: `${url(ctx, 'index')}?type=${t.value}`,
              active: type === t.value,
            }))
          : [],
      typeLabel: type ? (documentOf(type)?.single ?? k.plural) : '',
      createDocuments:
        side === 'purchase'
          ? Object.entries(DOCUMENTS).map(([value, d]) => ({ text: d.single, href: `${url(ctx, 'new')}?document=${value}` }))
          : [],
      statusFilters: Object.entries(INVOICE_STATUS).map(([value, l]) => ({
        value,
        text: l.text,
        href: `${url(ctx, 'index')}?status=${value}`,
      })),
      links: {
        create: url(ctx, 'new'),
        all: url(ctx, 'index'),
        export: `${url(ctx, 'export')}?${new URLSearchParams({ ...(status ? { status } : {}), ...(type ? { type } : {}) }).toString()}`,
        show: (id: string) => url(ctx, 'show', { id }),
      },
    })
  }

  async function exportList(ctx: HttpRequestContext): Promise<HttpResponse> {
    const status = listStatus(ctx)
    const type = listType(ctx)
    const data = await ctx.queries.ask(k.export, { ...(type ? { type } : { excludeReturns: true }), ...(status ? { status } : {}) })
    const csv = toCsv(
      data.columns.map((c) => c.label),
      data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))
    )
    return {
      kind: 'download',
      filename: `${k.file}-${localDate(new Date())}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: csv,
    }
  }

  async function form(
    ctx: HttpRequestContext,
    doc: InvoiceDetailDto | undefined,
    values: Values,
    extra: FormExtra,
    status?: number
  ): Promise<HttpResponse> {
    const [lookups, canCreate, canUpdate, canDelete, canPost, canCancel, canLedger, canPay, canHold, canSettle] = await Promise.all([
      ctx.queries.ask(k.lookups, {}),
      ctx.can(k.perm.create),
      ctx.can(k.perm.update),
      ctx.can(k.perm.delete),
      ctx.can(k.perm.post),
      ctx.can(k.perm.cancel),
      ctx.can('finance.ledger.read'),
      ctx.can('finance.payment.create'),
      ctx.can('finance.vendor-bill.hold'),
      ctx.can('finance.payment.post'),
    ])
    let balance: PartnerBalanceDto | undefined
    if (doc && canLedger) balance = await ctx.queries.ask(GetPartnerBalance, { partnerId: doc.partnerId })
    const s = doc?.status ?? 'draft'
    const returning = doc ? doc.type === k.returnType : values.isReturn === '1'
    const screen = screenOf(k, returning, doc?.type ?? values.document)
    const { direction } = screen
    const editable = (doc ? canUpdate : canCreate) && s === 'draft'
    const open = !!doc && s === 'posted' && Number(doc.residual) > 0
    const payHref = open && canPay && !doc.holdReason ? `${ctx.url(direction === 'out' ? 'receipts.new' : 'payments.new')}?invoice=${doc.id}&side=${side}` : ''
    const holdable = open && direction === 'in' && side === 'purchase' && canHold
    const account = open && canLedger && !returning ? await ctx.queries.ask(GetPartnerAccount, { id: doc.partnerId }) : null
    const view = doc
      ? invoiceView({
          doc,
          collects: direction === 'out',
          numberMissing: !!screen.numberLabel && !returning && !doc.supplierInvoiceNo,
          unapplied: account ? (direction === 'out' ? account.receivable : account.payable).unapplied : '',
          canPost,
          canSettle,
          canRelease: holdable,
          payHref,
          partnerHref: ctx.url('partners.show', { id: doc.partnerId }),
        })
      : { steps: [], todos: [] }
    const actions: Array<{ text: string; icon: string; form?: string; href?: string }> = []
    if (doc) {
      if (s === 'draft' && canPost && doc.lines.length)
        actions.push({ text: __('Kesinleştir'), icon: 'ti ti-circle-check', form: 'act-post' })
      if (payHref) actions.push({ text: direction === 'out' ? __('Tahsil et') : __('Öde'), icon: 'ti ti-cash', href: payHref })
      if (holdable) actions.push(doc.holdReason ? { text: __('Ödemeye aç'), icon: 'ti ti-player-play', form: 'act-release' } : { text: __('Ödemeyi durdur'), icon: 'ti ti-player-pause', href: '#hold' })
      if (s === 'posted' && doc.type === k.type && canCreate)
        actions.push({ text: __('İade faturası aç'), icon: 'ti ti-arrow-back-up', form: 'act-return' })
      if (s === 'posted' && canCancel) actions.push({ text: __('İptal et'), icon: 'ti ti-ban', href: '#cancel' })
    }
    const panels = doc ? await ctx.panels(InvoicePanel, { invoiceId: doc.id, type: doc.type, status: s }) : []
    const taxName = new Map(lookups.taxes.map((t) => [t.id, t.name]))
    const lines = doc?.lines ?? []
    const cur = doc?.currencyCode ?? ''
    return respond.view(
      'finance::invoices/form',
      {
        k: screen,
        doc: doc ?? null,
        panels,
        values,
        editable,
        locked: !editable,
        // Asıl faturaya bağlı iadede cari, para birimi ve kur değişmez.
        linked: !!doc?.returnOf,
        returnOf: doc?.returnOf
          ? {
              number: doc.returnOf.number,
              date: dmy(doc.returnOf.invoiceDate),
              href: url(ctx, 'show', { id: doc.returnOf.id }),
            }
          : null,
        returns: (doc?.returns ?? []).map((r) => ({
          number: r.number || __('Taslak iade'),
          amount: `${trMoney(r.payable)} ${doc!.currencyCode}`,
          href: url(ctx, 'show', { id: r.id }),
          badge: INVOICE_STATUS[r.status],
        })),
        returnLines: (doc?.returnableLines ?? []).map((l) => ({
          name: `qty_${l.lineId}`,
          description: l.description,
          uom: l.uomCode,
          price: trPrice(l.unitPrice),
          qty: trQty(l.qty),
          returnable: trQty(l.returnable),
          none: Number(l.returnable) <= 0,
          value: extra.returnQty?.[l.lineId] ?? (l.selected === '0' ? '' : trQty(l.selected)),
        })),
        ...extra,
        deletable: !!doc && canDelete && s === 'draft',
        actions,
        steps: view.steps,
        todos: view.todos,
        badge: doc ? (INVOICE_STATUS[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
        payment: doc?.paymentState ? PAYMENT[doc.paymentState] : null,
        partner: lookups.partners.find((p) => p.id === (doc?.partnerId ?? values.partnerId)) ?? null,
        balance: balance
          ? {
              value: `${trMoney(balance.balance)} TRY`,
              overdue: Number(balance.overdue) > 0 ? `${trMoney(balance.overdue)} TRY` : '',
              side: Number(balance.balance) > 0 ? __('Borçlu') : Number(balance.balance) < 0 ? __('Alacaklı') : __('Kapalı'),
              href: `/finance/partners/${doc!.partnerId}`,
            }
          : null,
        banner:
          s === 'pending_approval'
            ? {
                variant: 'info',
                message: __('Fatura onay bekliyor; onaylanınca numara verilip kesinleşir.'),
                ...(doc?.approvalRequestId ? { href: `/base/approvals/${doc.approvalRequestId}` } : {}),
              }
            : s === 'cancelled'
              ? { variant: 'neutral', message: __('Fatura iptal edildi. Gerekçe: {cancelReason}', { cancelReason: doc!.cancelReason }) }
              : s === 'posted'
                ? {
                    variant: 'neutral',
                    message: returning
                      ? __('Kesinleşmiş iade faturası değiştirilemez; düzeltme için iptal edilir.')
                      : screen.stopaj
                        ? __('Kesinleşmiş belge değiştirilemez; düzeltme için iptal edilir.')
                        : __('Kesinleşmiş fatura değiştirilemez; düzeltme için iptal veya iade faturası kullanılır.'),
                  }
                : doc?.withholdingBelowLimit
                  ? {
                      variant: 'warning',
                      message: __('{codes} kodlu satırların KDV dahil toplamı {limit} TL tevkifat sınırını aşmıyor; bu tutarda kısmi tevkifat yapılmaz. Aynı işin başka faturası yoksa satırdaki tevkifatı kaldırın.', { codes: doc.withholdingBelowLimit.codes.join(', '), limit: trMoney(doc.withholdingBelowLimit.limit) }),
                    }
                  : null,
        lines: lines.map((l) => ({
          ...l,
          qtyText: trQty(l.qty),
          priceText: trPrice(l.unitPrice),
          discountText: Number(l.discountRate) > 0 ? `%${trQty(l.discountRate)}` : '',
          netText: trMoney(l.netAmount),
          taxLabel: [
            l.taxText || __('Vergisiz'),
            ...(l.withholdingCode ? [`tevkifat ${l.withholdingCode}`] : []),
            ...(l.exemptionCode ? [`istisna ${l.exemptionCode}`] : []),
            ...(l.accountRole === 'landed' ? [__('mal maliyetine dağıtılacak')] : []),
          ].join(' · '),
          sourceText: l.source ? sourceLabel(l.source.type) : '',
        })),
        taxes: (doc?.taxes ?? []).map((t) => ({
          name: taxName.get(t.taxId) ?? `${TAX_TYPE[t.type] ?? t.type} ${rateLabel(t.rate)}`,
          code: t.taxCode,
          rate: rateLabel(t.rate),
          base: trMoney(t.baseAmount),
          amount: trMoney(t.amount),
          withholding: t.withholdingCode ? `${t.withholdingCode} · ${trMoney(t.withheldAmount)}` : '–',
          exemption: t.exemptionCode || '–',
        })),
        installments: (doc?.installments ?? []).map((i) => ({
          due: dmy(i.dueDate),
          amount: trMoney(i.amount),
          residual: trMoney(i.residual),
        })),
        settlements: settlementRows(doc?.settlements ?? [], doc?.id),
        totals: doc
          ? {
              rows: [
                { label: __('İskonto'), value: trMoney(doc.totals.discount) },
                { label: __('Matrah'), value: trMoney(doc.totals.subtotal) },
                { label: __('Vergiler'), value: trMoney(doc.totals.tax) },
                { label: __('Belge toplamı'), value: trMoney(doc.totals.total) },
                ...(Number(doc.totals.withholding) > 0
                  ? [{ label: __('Tevkifat ve stopaj'), value: `−${trMoney(doc.totals.withholding)}` }]
                  : []),
              ],
              grand: {
                label: `${screen.payLabel} (${cur})`,
                value: trMoney(doc.totals.payable),
              },
              local: cur === 'TRY' ? '' : `${trMoney(doc.totals.payableLocal)} TRY (kur ${decimalText(doc.rate)})`,
            }
          : null,
        text: {
          date: dmy(doc?.invoiceDate),
          due: dmy(doc?.dueDate),
          residual: doc && s === 'posted' ? `${trMoney(doc.residual)} ${cur}` : '',
          source: doc?.source ? sourceLabel(doc.source.type) : '',
        },
        options: {
          partners: lookups.partners.map((c) => ({ value: c.id, label: c.name, sublabel: c.code })),
          variants: lookups.variants.map((v) => ({ value: v.id, label: v.name, sublabel: v.code })),
          currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
          paymentTerms: lookups.paymentTerms.map((t) => ({ value: t.id, label: t.name })),
          units: lookups.units.map((u) => ({ value: u.code, label: u.name, sublabel: u.code })),
          taxes: lookups.taxes
            .filter((t) => !screen.stopaj || t.type !== 'income_withholding')
            .map((t) => ({ value: t.id, label: t.name })),
          stopaj: lookups.taxes
            .filter((t) => t.type === 'income_withholding')
            .map((t) => ({ value: t.id, label: t.name })),
          withholdings: lookups.withholdings.map((w) => ({ value: w.code, label: `${w.code} · ${w.name}` })),
          costKinds: k.lookups === GetVendorBillLookups ? costKindOptions() : [],
          exemptions: lookups.exemptions.map((e) => ({ value: e.code, label: `${e.code} · ${e.name}` })),
        },
        productInstalled: lookups.productInstalled,
        links: {
          index: returning ? ctx.url('returns.index') : url(ctx, 'index'),
          action: doc ? url(ctx, 'update', { id: doc.id }) : url(ctx, 'store'),
          lines: doc ? url(ctx, 'lines.store', { id: doc.id }) : '',
          returnLines: doc ? url(ctx, 'return-lines', { id: doc.id }) : '',
          removeLine: (lineId: string) => (doc ? url(ctx, 'lines.remove', { id: doc.id, lineId }) : ''),
          act: (action: string) => (doc ? url(ctx, 'act', { id: doc.id, action }) : ''),
          remove: doc ? url(ctx, 'delete', { id: doc.id }) : '',
        },
      },
      status
    )
  }

  const create = (ctx: HttpRequestContext) =>
    form(ctx, undefined, {
      partnerId: str(ctx.query.partner),
      isReturn: ctx.query.return === '1' ? '1' : '',
      document: side === 'purchase' && documentOf(str(ctx.query.document)) ? str(ctx.query.document) : '',
    }, {})

  async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
    const v: Values = { ...headerValues(ctx), isReturn: str(ctx.body.isReturn), document: str(ctx.body.document) }
    try {
      const doc = await ctx.commands.dispatch(k.create, {
        ...headerInput(v),
        isReturn: v.isReturn === '1',
        ...(v.document ? { document: v.document as PurchaseDocumentDto } : {}),
      })
      return show(ctx, doc.id, 'created')
    } catch (error) {
      return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
    }
  }

  const SAVED: Record<string, string> = {
    created: __('Taslak açıldı. Şimdi satırları ekleyin.'),
    header: __('Fatura kaydedildi.'),
    lines: __('Satırlar güncellendi; vergi dökümü yeniden hesaplandı.'),
    cancel: __('Fatura iptal edildi; cari hesaba ters kayıt yazıldı.'),
    hold: __('Faturanın ödemesi durduruldu; ödeme önerisine ve otomatik kapatmaya girmez.'),
    release: __('Fatura yeniden ödemeye açıldı.'),
    return: __('İade taslağı açıldı. İade miktarlarını kontrol edip kesinleştirin.'),
    quantities: __('İade miktarları güncellendi; vergi dökümü yeniden hesaplandı.'),
  }

  async function showPage(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    const key = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
    const saved =
      key === 'post' ? (doc.status === 'posted' ? __('Fatura kesinleşti: {number}.', { number: doc.number }) : '') : (SAVED[key] ?? '')
    return form(ctx, doc, valuesOf(doc), saved ? { saved } : {})
  }

  async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
    const before = await load(ctx)
    const v = headerValues(ctx)
    if (before.returnOf) Object.assign(v, { partnerId: before.partnerId, currencyCode: before.currencyCode })
    try {
      await ctx.commands.dispatch(k.update, {
        ...headerInput(v),
        id: ctx.params.id!,
        version: Number(ctx.body.version),
      })
      return show(ctx, ctx.params.id!, 'header')
    } catch (error) {
      return form(ctx, before, v, { failure: formFailure(error) }, 422)
    }
  }

  /** Asıl faturaya bağlı iadenin miktarları; alanlar `qty_<asıl satır>` adını taşır. */
  async function saveReturn(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    const lines = doc.returnableLines.map((l) => ({
      lineId: l.lineId,
      qty: str(ctx.body[`qty_${l.lineId}`]).trim() || '0',
    }))
    try {
      await ctx.commands.dispatch(k.returnLines, {
        id: doc.id,
        version: Number(ctx.body.version) || doc.version,
        lines,
      })
      return respond.redirect(`${url(ctx, 'show', { id: doc.id })}?saved=quantities#lines`)
    } catch (error) {
      const failure = formFailure(error)
      const fields = Object.fromEntries(
        Object.entries(failure.fields).map(([path, message]) => {
          const line = lines[Number(/^lines\.(\d+)\./.exec(path)?.[1] ?? -1)]
          return [line ? `qty_${line.lineId}` : path, message]
        })
      )
      const returnQty = Object.fromEntries(lines.map((l) => [l.lineId, l.qty]))
      return form(ctx, doc, valuesOf(doc), { failure: { ...failure, fields }, returnQty }, 422)
    }
  }

  async function addLine(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    const v: Values = Object.fromEntries(LINE_KEYS.map((key) => [key, str(ctx.body[key])]))
    const line: Record<string, unknown> = {}
    for (const key of LINE_KEYS) if (v[key] && key !== 'taxId' && key !== 'stopajId') line[key] = v[key]
    // Vergi seçilmediyse ürünün vergileri gelir; seçildiyse yalnızca o vergi uygulanır.
    if (v.taxId) line.taxIds = [v.taxId]
    // Makbuz ve gider pusulasında KDV ile stopaj ayrı seçilir; ürünün vergisi uygulanmaz.
    if (documentOf(doc.type)) line.taxIds = [v.taxId, v.stopajId].filter(Boolean)
    const index = doc.lines.length
    try {
      await ctx.commands.dispatch(k.lines, {
        id: doc.id,
        version: doc.version,
        lines: [...doc.lines.map(asInput), line as unknown as InvoiceLineInput],
      })
      return respond.redirect(`${url(ctx, 'show', { id: doc.id })}?saved=lines#lines`)
    } catch (error) {
      const failure = formFailure(error)
      const fields: Record<string, string> = {}
      for (const [path, message] of Object.entries(failure.fields)) {
        const m = /^lines\.(\d+)\.(.+)$/.exec(path)
        if (m && Number(m[1]) === index) fields[m[2] === 'taxIds' ? 'taxId' : m[2]!] = message
        else if (m) fields._other = __('{value}. satır {value2}: {message}', { value: Number(m[1]) + 1, value2: m[2], message })
        else fields[path] = message
      }
      return form(ctx, doc, valuesOf(doc), { line: { values: v, failure: { ...failure, fields } } }, 422)
    }
  }

  async function removeLine(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    try {
      await ctx.commands.dispatch(k.lines, {
        id: doc.id,
        version: doc.version,
        lines: doc.lines.filter((l) => l.id !== ctx.params.lineId).map(asInput),
      })
      return respond.redirect(`${url(ctx, 'show', { id: doc.id })}?saved=lines#lines`)
    } catch (error) {
      return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
    }
  }

  /** Süreç düğmeleri: kesinleştir, iptal et, iade aç, ödemeyi durdur ve aç. */
  async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    const action = ctx.params.action ?? ''
    const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
    try {
      if (action === 'post') await ctx.commands.dispatch(k.post, ref)
      else if (action === 'cancel') await ctx.commands.dispatch(k.cancel, { ...ref, reason: str(ctx.body.reason) })
      else if (action === 'hold' && side === 'purchase') await ctx.commands.dispatch(HoldVendorBill, { ...ref, reason: str(ctx.body.holdReason) })
      else if (action === 'release' && side === 'purchase') await ctx.commands.dispatch(ReleaseVendorBill, ref)
      else if (action === 'return') {
        const created = await ctx.commands.dispatch(k.createReturn, { invoiceId: doc.id })
        return show(ctx, created.id, 'return')
      } else return show(ctx, doc.id)
      return show(ctx, doc.id, action)
    } catch (error) {
      const failure = formFailure(error)
      // Durdurma nedeni ile iptal gerekçesi aynı sayfada ayrı alanlardır.
      if (action === 'hold' && failure.fields.reason) return form(ctx, doc, valuesOf(doc), { failure: { ...failure, fields: { holdReason: failure.fields.reason } } }, 422)
      return form(ctx, doc, valuesOf(doc), { failure }, 422)
    }
  }

  async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    return respond.view('finance::invoices/delete', {
      doc,
      k: screenOf(k, doc.type === k.returnType, doc.type),
      title: __('{single} taslağı silinsin mi?', { single: screenOf(k, doc.type === k.returnType, doc.type).single }),
      links: { show: url(ctx, 'show', { id: doc.id }), destroy: url(ctx, 'destroy', { id: doc.id }) },
    })
  }

  async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    try {
      await ctx.commands.dispatch(k.remove, { id: doc.id })
      return respond.redirect(doc.type === k.returnType ? ctx.url('returns.index') : url(ctx, 'index'))
    } catch (error) {
      return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
    }
  }

  return {
    index,
    exportList,
    create,
    store,
    show: showPage,
    update,
    addLine,
    removeLine,
    saveReturn,
    act,
    confirmDelete,
    destroy,
  }
}

// --- İade faturaları (iki tarafın ortak listesi) ------------------------------------------------

/** Rolün görebildiği taraflar: satış iadesi satış faturası, alış iadesi alış faturası iznindedir. */
async function returnSides(ctx: HttpRequestContext, permission: 'read' | 'export' | 'create') {
  const sides = [
    [KINDS.sales, `finance.invoice.${permission}`],
    [KINDS.purchase, `finance.vendor-bill.${permission === 'export' ? 'read' : permission}`],
  ] as const
  const allowed = await Promise.all(sides.map(([, p]) => ctx.can(p)))
  return sides.filter((_, i) => allowed[i]).map(([k]): Kind => k)
}

export async function returnsIndex(ctx: HttpRequestContext): Promise<HttpResponse> {
  const type = str(ctx.query.type)
  const status = listStatus(ctx)
  const [sides, creatable, exportable] = await Promise.all([
    returnSides(ctx, 'read'),
    returnSides(ctx, 'create'),
    returnSides(ctx, 'export'),
  ])
  const shown = RETURN_TYPES[type as keyof typeof RETURN_TYPES] ? sides.filter((k) => k.returnType === type) : sides
  const docs = (
    await Promise.all(shown.map((k) => ctx.queries.ask(k.list, { type: k.returnType, ...(status ? { status } : {}) })))
  )
    .flat()
    .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate) || b.createdAt.localeCompare(a.createdAt))
  const all = ctx.url('returns.index')
  const views = [
    { label: __('Tümü'), href: all, active: !type && !status },
    ...sides.map((k) => ({
      label: RETURN_TYPES[k.returnType].text,
      href: `${all}?type=${k.returnType}`,
      active: type === k.returnType,
    })),
    ...Object.entries(INVOICE_STATUS).map(([value, s]) => ({
      label: s.text,
      href: `${all}?status=${value}`,
      active: status === value,
    })),
  ]
  return respond.view('finance::invoices/returns', {
    views,
    active: views.find((v) => v.active)?.label ?? __('Tümü'),
    filtered: !!type || !!status,
    create: creatable.map((k) => ({
      text: __('Elle {text}', { text: RETURN_TYPES[k.returnType].text.toLocaleLowerCase(currentLocale()) }),
      href: `${ctx.url(`${k.route}.new`)}?return=1`,
    })),
    canExport: exportable.length > 0,
    rows: docs.map((d) => {
      const t = RETURN_TYPES[d.type as keyof typeof RETURN_TYPES]
      return {
        number: d.number || __('Taslak'),
        href: ctx.url(`${t.route}.show`, { id: d.id }),
        type: t.text,
        partner: d.partnerName || d.partnerId,
        partnerCode: d.partnerCode,
        partnerNo: d.supplierInvoiceNo,
        date: dmy(d.invoiceDate),
        total: `${trMoney(d.totals.payable)} ${d.currencyCode}`,
        residual: d.status === 'posted' ? `${trMoney(d.residual)} ${d.currencyCode}` : '–',
        ...badges(d),
      }
    }),
    links: { all, export: ctx.url('returns.export') },
  })
}

export async function returnsExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const parts = await Promise.all(
    (await returnSides(ctx, 'export')).map((k) => ctx.queries.ask(k.export, { type: k.returnType }))
  )
  const columns = parts[0]?.columns ?? []
  return {
    kind: 'download',
    filename: `iade-faturalari-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(
      columns.map((c) => c.label),
      parts.flatMap((p) => p.rows).map((r) => columns.map((c) => r[c.key] ?? ''))
    ),
  }
}
