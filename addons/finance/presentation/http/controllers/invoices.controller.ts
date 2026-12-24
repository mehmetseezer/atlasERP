/**
 * Fatura ekranları (Modül Kitapçığı finance, "Ekranlar ve menü · Faturalar"): satış ve alış
 * faturası listesi, kayıt (kimlik bandı, Genel, Satırlar, vergi dökümü, toplamlar, bağlam paneli:
 * cari bakiye ve kaynak belge) ve süreç düğmeleri. İki yön aynı denetleyiciyi paylaşır.
 */
import { respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelInvoice,
  CancelVendorBill,
  CreateInvoice,
  CreateVendorBill,
  DeleteInvoice,
  DeleteVendorBill,
  ExportInvoices,
  ExportVendorBills,
  GetInvoice,
  GetInvoiceLookups,
  GetPartnerBalance,
  GetVendorBill,
  ListInvoices,
  ListVendorBills,
  PostInvoice,
  PostVendorBill,
  SaveInvoiceLines,
  SaveVendorBillLines,
  UpdateInvoice,
  UpdateVendorBill,
  type InvoiceDetailDto,
  type InvoiceInput,
  type InvoiceLineDto,
  type InvoiceLineInput,
  type PartnerBalanceDto,
} from '../../../contracts/index.ts'
import { settlementRows } from '../settlements.ts'
import { dmy, formFailure, rateLabel, str, trMoney, trPrice, trQty, type FormFailure } from '../form-errors.ts'

export const INVOICE_STATUS: Record<string, { text: string; variant: string }> = {
  draft: { text: 'Taslak', variant: 'neutral' },
  pending_approval: { text: 'Onayda', variant: 'warning' },
  posted: { text: 'Kesinleşti', variant: 'info' },
  cancelled: { text: 'İptal', variant: 'neutral' },
}
const PAYMENT: Record<string, { text: string; variant: string }> = {
  unpaid: { text: 'Açık', variant: 'warning' },
  partial: { text: 'Kısmi kapandı', variant: 'info' },
  paid: { text: 'Kapandı', variant: 'success' },
}
const TAX_TYPE: Record<string, string> = {
  vat: 'KDV',
  communication: 'ÖİV',
  accommodation: 'Konaklama vergisi',
  special_consumption: 'ÖTV',
  stamp: 'Damga vergisi',
  income_withholding: 'Stopaj',
}

/** Yöne göre komutlar, izinler, rotalar ve metinler. */
const KINDS = {
  out: {
    route: 'invoices',
    plural: 'Satış faturaları',
    single: 'Satış faturası',
    partner: 'Müşteri',
    list: ListInvoices,
    get: GetInvoice,
    export: ExportInvoices,
    create: CreateInvoice,
    update: UpdateInvoice,
    lines: SaveInvoiceLines,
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
  in: {
    route: 'bills',
    plural: 'Alış faturaları',
    single: 'Alış faturası',
    partner: 'Tedarikçi',
    list: ListVendorBills,
    get: GetVendorBill,
    export: ExportVendorBills,
    create: CreateVendorBill,
    update: UpdateVendorBill,
    lines: SaveVendorBillLines,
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
} as const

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
  'withholdingCode',
  'exemptionCode',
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
}

export function invoiceController(direction: 'out' | 'in') {
  const k: Kind = KINDS[direction]
  const url = (ctx: HttpRequestContext, name: string, params?: Record<string, string>) =>
    ctx.url(`${k.route}.${name}`, params)
  const load = (ctx: HttpRequestContext) => ctx.queries.ask(k.get, { id: ctx.params.id! })
  const show = (ctx: HttpRequestContext, id: string, saved = '') =>
    respond.redirect(`${url(ctx, 'show', { id })}${saved ? `?saved=${saved}` : ''}`)

  async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
    const status = typeof ctx.query.status === 'string' && INVOICE_STATUS[ctx.query.status] ? ctx.query.status : ''
    const [docs, canCreate, canExport] = await Promise.all([
      ctx.queries.ask(k.list, status ? { status: status as 'draft' } : {}),
      ctx.can(k.perm.create),
      ctx.can(k.perm.export),
    ])
    return respond.view('finance::invoices/index', {
      k: { plural: k.plural, single: k.single, partner: k.partner, direction },
      status,
      statusLabel: status ? INVOICE_STATUS[status]!.text : '',
      canCreate,
      canExport,
      rows: docs.map((d) => ({
        id: d.id,
        number: d.number || 'Taslak',
        partner: d.partnerName || d.partnerId,
        partnerCode: d.partnerCode,
        supplierNo: d.supplierInvoiceNo,
        date: dmy(d.invoiceDate),
        due: dmy(d.dueDate),
        total: `${trMoney(d.totals.payable)} ${d.currencyCode}`,
        residual: d.status === 'posted' ? `${trMoney(d.residual)} ${d.currencyCode}` : '–',
        badge: INVOICE_STATUS[d.status] ?? { text: d.status, variant: 'neutral' },
        payment: d.paymentState ? PAYMENT[d.paymentState] : null,
      })),
      statusFilters: Object.entries(INVOICE_STATUS).map(([value, l]) => ({
        value,
        text: l.text,
        href: `${url(ctx, 'index')}?status=${value}`,
      })),
      links: {
        create: url(ctx, 'new'),
        all: url(ctx, 'index'),
        export: `${url(ctx, 'export')}${status ? `?status=${status}` : ''}`,
        show: (id: string) => url(ctx, 'show', { id }),
      },
    })
  }

  async function exportList(ctx: HttpRequestContext): Promise<HttpResponse> {
    const status = typeof ctx.query.status === 'string' && INVOICE_STATUS[ctx.query.status] ? ctx.query.status : ''
    const data = await ctx.queries.ask(k.export, status ? { status: status as 'draft' } : {})
    const csv = toCsv(
      data.columns.map((c) => c.label),
      data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))
    )
    return {
      kind: 'download',
      filename: `${k.file}-${new Date().toISOString().slice(0, 10)}.csv`,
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
    const [lookups, canCreate, canUpdate, canDelete, canPost, canCancel, canLedger, canPay] = await Promise.all([
      ctx.queries.ask(GetInvoiceLookups, { direction }),
      ctx.can(k.perm.create),
      ctx.can(k.perm.update),
      ctx.can(k.perm.delete),
      ctx.can(k.perm.post),
      ctx.can(k.perm.cancel),
      ctx.can('finance.ledger.read'),
      ctx.can('finance.payment.create'),
    ])
    let balance: PartnerBalanceDto | undefined
    if (doc && canLedger) balance = await ctx.queries.ask(GetPartnerBalance, { partnerId: doc.partnerId })
    const s = doc?.status ?? 'draft'
    const editable = (doc ? canUpdate : canCreate) && s === 'draft'
    const actions: Array<{ text: string; icon: string; form?: string; href?: string }> = []
    if (doc) {
      if (s === 'draft' && canPost && doc.lines.length)
        actions.push({ text: 'Kesinleştir', icon: 'ti ti-circle-check', form: 'act-post' })
      if (s === 'posted' && canPay && Number(doc.residual) > 0)
        actions.push({
          text: direction === 'out' ? 'Tahsil et' : 'Öde',
          icon: 'ti ti-cash',
          href: `${ctx.url(direction === 'out' ? 'receipts.new' : 'payments.new')}?invoice=${doc.id}`,
        })
      if (s === 'posted' && canCancel) actions.push({ text: 'İptal et', icon: 'ti ti-ban', href: '#cancel' })
    }
    const taxName = new Map(lookups.taxes.map((t) => [t.id, t.name]))
    const lines = doc?.lines ?? []
    const cur = doc?.currencyCode ?? ''
    return respond.view(
      'finance::invoices/form',
      {
        k: { plural: k.plural, single: k.single, partner: k.partner, direction },
        doc: doc ?? null,
        values,
        editable,
        locked: !editable,
        ...extra,
        deletable: !!doc && canDelete && s === 'draft',
        actions,
        badge: doc ? (INVOICE_STATUS[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
        payment: doc?.paymentState ? PAYMENT[doc.paymentState] : null,
        partner: lookups.partners.find((p) => p.id === (doc?.partnerId ?? values.partnerId)) ?? null,
        balance: balance
          ? {
              value: `${trMoney(balance.balance)} TRY`,
              overdue: Number(balance.overdue) > 0 ? `${trMoney(balance.overdue)} TRY` : '',
              side: Number(balance.balance) > 0 ? 'Borçlu' : Number(balance.balance) < 0 ? 'Alacaklı' : 'Kapalı',
              href: `/finance/partners/${doc!.partnerId}`,
            }
          : null,
        banner:
          s === 'pending_approval'
            ? {
                variant: 'info',
                message: 'Fatura onay bekliyor; onaylanınca numara verilip kesinleşir.',
                ...(doc?.approvalRequestId ? { href: `/base/approvals/${doc.approvalRequestId}` } : {}),
              }
            : s === 'cancelled'
              ? { variant: 'neutral', message: `Fatura iptal edildi. Gerekçe: ${doc!.cancelReason}` }
              : s === 'posted'
                ? {
                    variant: 'neutral',
                    message: 'Kesinleşmiş fatura değiştirilemez; düzeltme için iptal veya iade faturası kullanılır.',
                  }
                : null,
        lines: lines.map((l) => ({
          ...l,
          qtyText: trQty(l.qty),
          priceText: trPrice(l.unitPrice),
          discountText: Number(l.discountRate) > 0 ? `%${trQty(l.discountRate)}` : '',
          netText: trMoney(l.netAmount),
          taxLabel: [
            l.taxText || 'Vergisiz',
            ...(l.withholdingCode ? [`tevkifat ${l.withholdingCode}`] : []),
            ...(l.exemptionCode ? [`istisna ${l.exemptionCode}`] : []),
          ].join(' · '),
          sourceText: l.source ? `${l.source.type}` : '',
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
                { label: 'İskonto', value: trMoney(doc.totals.discount) },
                { label: 'Matrah', value: trMoney(doc.totals.subtotal) },
                { label: 'Vergiler', value: trMoney(doc.totals.tax) },
                { label: 'Belge toplamı', value: trMoney(doc.totals.total) },
                ...(Number(doc.totals.withholding) > 0
                  ? [{ label: 'Tevkifat ve stopaj', value: `−${trMoney(doc.totals.withholding)}` }]
                  : []),
              ],
              grand: {
                label: `${direction === 'out' ? 'Tahsil edilecek' : 'Ödenecek'} (${cur})`,
                value: trMoney(doc.totals.payable),
              },
              local: cur === 'TRY' ? '' : `${trMoney(doc.totals.payableLocal)} TRY (kur ${doc.rate.replace('.', ',')})`,
            }
          : null,
        text: {
          date: dmy(doc?.invoiceDate),
          due: dmy(doc?.dueDate),
          residual: doc && s === 'posted' ? `${trMoney(doc.residual)} ${cur}` : '',
          source: doc?.source ? `${doc.source.type} · ${doc.source.id}` : '',
        },
        options: {
          partners: lookups.partners.map((c) => ({ value: c.id, label: c.name, sublabel: c.code })),
          variants: lookups.variants.map((v) => ({ value: v.id, label: v.name, sublabel: v.code })),
          currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
          paymentTerms: lookups.paymentTerms.map((t) => ({ value: t.id, label: t.name })),
          units: lookups.units.map((u) => ({ value: u.code, label: u.name, sublabel: u.code })),
          taxes: lookups.taxes.map((t) => ({ value: t.id, label: t.name })),
          withholdings: lookups.withholdings.map((w) => ({ value: w.code, label: `${w.code} · ${w.name}` })),
          exemptions: lookups.exemptions.map((e) => ({ value: e.code, label: `${e.code} · ${e.name}` })),
        },
        productInstalled: lookups.productInstalled,
        links: {
          index: url(ctx, 'index'),
          action: doc ? url(ctx, 'update', { id: doc.id }) : url(ctx, 'store'),
          lines: doc ? url(ctx, 'lines.store', { id: doc.id }) : '',
          removeLine: (lineId: string) => (doc ? url(ctx, 'lines.remove', { id: doc.id, lineId }) : ''),
          act: (action: string) => (doc ? url(ctx, 'act', { id: doc.id, action }) : ''),
          remove: doc ? url(ctx, 'delete', { id: doc.id }) : '',
        },
      },
      status
    )
  }

  const create = (ctx: HttpRequestContext) =>
    form(ctx, undefined, { partnerId: typeof ctx.query.partner === 'string' ? ctx.query.partner : '' }, {})

  async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
    const v = headerValues(ctx)
    try {
      const doc = await ctx.commands.dispatch(k.create, headerInput(v))
      return show(ctx, doc.id, 'created')
    } catch (error) {
      return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
    }
  }

  const SAVED: Record<string, string> = {
    created: 'Taslak açıldı. Şimdi satırları ekleyin.',
    header: 'Fatura kaydedildi.',
    lines: 'Satırlar güncellendi; vergi dökümü yeniden hesaplandı.',
    cancel: 'Fatura iptal edildi; cari hesaba ters kayıt yazıldı.',
  }

  async function showPage(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    const key = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
    const saved =
      key === 'post' ? (doc.status === 'posted' ? `Fatura kesinleşti: ${doc.number}.` : '') : (SAVED[key] ?? '')
    return form(ctx, doc, valuesOf(doc), saved ? { saved } : {})
  }

  async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
    const v = headerValues(ctx)
    try {
      await ctx.commands.dispatch(k.update, {
        ...headerInput(v),
        id: ctx.params.id!,
        version: Number(ctx.body.version),
      })
      return show(ctx, ctx.params.id!, 'header')
    } catch (error) {
      return form(ctx, await load(ctx), v, { failure: formFailure(error) }, 422)
    }
  }

  async function addLine(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    const v: Values = Object.fromEntries(LINE_KEYS.map((key) => [key, str(ctx.body[key])]))
    const line: Record<string, unknown> = {}
    for (const key of LINE_KEYS) if (v[key] && key !== 'taxId') line[key] = v[key]
    // Vergi seçilmediyse ürünün vergileri gelir; seçildiyse yalnızca o vergi uygulanır.
    if (v.taxId) line.taxIds = [v.taxId]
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
        else if (m) fields._other = `${Number(m[1]) + 1}. satır ${m[2]}: ${message}`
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

  /** Süreç düğmeleri: kesinleştir, iptal et. */
  async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    const action = ctx.params.action ?? ''
    const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
    try {
      if (action === 'post') await ctx.commands.dispatch(k.post, ref)
      else if (action === 'cancel') await ctx.commands.dispatch(k.cancel, { ...ref, reason: str(ctx.body.reason) })
      else return show(ctx, doc.id)
      return show(ctx, doc.id, action)
    } catch (error) {
      return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
    }
  }

  async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    return respond.view('finance::invoices/delete', {
      doc,
      k: { plural: k.plural, single: k.single },
      title: `${k.single} taslağı silinsin mi?`,
      links: { show: url(ctx, 'show', { id: doc.id }), destroy: url(ctx, 'destroy', { id: doc.id }) },
    })
  }

  async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
    try {
      await ctx.commands.dispatch(k.remove, { id: ctx.params.id! })
      return respond.redirect(url(ctx, 'index'))
    } catch (error) {
      const doc = await load(ctx)
      return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
    }
  }

  return { index, exportList, create, store, show: showPage, update, addLine, removeLine, act, confirmDelete, destroy }
}
