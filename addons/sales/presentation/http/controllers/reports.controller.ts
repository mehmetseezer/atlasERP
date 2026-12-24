/**
 * Satış raporları, satış yönetimi çalışma alanı ve proforma çıktısı (Modül Kitapçığı sales,
 * "Raporlar", "Ekranlar ve menü" ve iş kuralı 12).
 */
import { localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportSalesOrders,
  GetOrderAging,
  GetPendingDeliveries,
  GetQuotation,
  GetSalesOrder,
  GetSalesSummary,
  GetSalesWorkspace,
  GetUninvoicedDeliveries,
  RecordOrderPrint,
  RecordQuotationPrint,
  type SalesSummaryDto,
} from '../../../contracts/index.ts'
import { dmy, trMoney, trPrice, trQty, type Kind } from './documents.controller.ts'

const today = () => localDate(new Date())
const monthStart = () => `${today().slice(0, 8)}01`
const ISO = /^\d{4}-\d{2}-\d{2}$/

const GROUPS: Record<SalesSummaryDto['groupBy'], string> = {
  customer: 'Müşteri',
  rep: 'Satış temsilcisi',
  product: 'Ürün',
  month: 'Ay',
}
const DELIVERY: Record<string, string> = { none: 'Sevk edilmedi', partial: 'Kısmi sevk', full: 'Sevk edildi' }
const INVOICE: Record<string, string> = { none: 'Faturalanmadı', partial: 'Kısmi fatura', full: 'Faturalandı' }

/** Rapor sayfalarının ortak sekmeleri (D365'te rapor menüsü). */
function reportTabs(ctx: HttpRequestContext, active: string) {
  return [
    { label: 'Satış özeti', href: ctx.url('reports.summary'), active: active === 'summary' },
    { label: 'Açık sipariş yaşlandırma', href: ctx.url('reports.aging'), active: active === 'aging' },
    { label: 'Sevk bekleyen', href: ctx.url('reports.pending'), active: active === 'pending' },
    { label: 'Faturalanmamış sevkiyat', href: ctx.url('reports.uninvoiced'), active: active === 'uninvoiced' },
  ]
}

export async function summary(ctx: HttpRequestContext): Promise<HttpResponse> {
  const q = (k: string) => (typeof ctx.query[k] === 'string' ? (ctx.query[k] as string) : '')
  const from = ISO.test(q('from')) ? q('from') : monthStart()
  const to = ISO.test(q('to')) ? q('to') : today()
  const groupBy = (q('groupBy') in GROUPS ? q('groupBy') : 'customer') as SalesSummaryDto['groupBy']
  const data = await ctx.queries.ask(GetSalesSummary, { from, to, groupBy })
  return respond.view('sales::reports/summary', {
    tabs: reportTabs(ctx, 'summary'),
    values: { from, to, groupBy },
    groupLabel: GROUPS[groupBy],
    showQty: groupBy === 'product',
    rows: data.rows.map((r) => ({
      ...r,
      qtyText: trQty(r.qty),
      net: trMoney(r.netLocal),
      total: trMoney(r.totalLocal),
    })),
    totals: {
      count: data.totals.orderCount,
      net: trMoney(data.totals.netLocal),
      total: trMoney(data.totals.totalLocal),
    },
    period: `${dmy(from)} – ${dmy(to)}`,
    options: { groups: Object.entries(GROUPS).map(([value, label]) => ({ value, label })) },
    links: { action: ctx.url('reports.summary') },
  })
}

export async function aging(ctx: HttpRequestContext): Promise<HttpResponse> {
  const asOf = typeof ctx.query.asOf === 'string' && ISO.test(ctx.query.asOf) ? ctx.query.asOf : today()
  const data = await ctx.queries.ask(GetOrderAging, { asOf })
  return respond.view('sales::reports/aging', {
    tabs: reportTabs(ctx, 'aging'),
    asOf,
    asOfText: dmy(asOf),
    buckets: data.buckets.map((b) => ({ ...b, total: trMoney(b.totalLocal) })),
    rows: data.rows.map((r) => ({
      ...r,
      date: dmy(r.documentDate),
      delivery: DELIVERY[r.deliveryStatus] ?? r.deliveryStatus,
      invoice: INVOICE[r.invoiceStatus] ?? r.invoiceStatus,
      total: trMoney(r.totalLocal),
    })),
    links: { action: ctx.url('reports.aging'), order: (id: string) => ctx.url('orders.show', { id }) },
  })
}

function lineReport(kind: 'pending' | 'uninvoiced') {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const data =
      kind === 'pending'
        ? await ctx.queries.ask(GetPendingDeliveries, {})
        : await ctx.queries.ask(GetUninvoicedDeliveries, {})
    return respond.view('sales::reports/lines', {
      kind,
      tabs: reportTabs(ctx, kind),
      title: kind === 'pending' ? 'Sevk bekleyen siparişler' : 'Faturalanmamış sevkiyatlar',
      openLabel: kind === 'pending' ? 'Kalan sevk' : 'Faturalanacak',
      empty:
        kind === 'pending'
          ? 'Onaylı siparişlerde sevk edilmemiş ürün satırı yok.'
          : 'Sevk edilip faturalanmamış ürün satırı yok.',
      rows: data.rows.map((r) => ({
        ...r,
        date: dmy(r.documentDate),
        requested: dmy(r.requestedDate),
        ordered: trQty(r.qtyOrdered),
        delivered: trQty(r.qtyDelivered),
        invoiced: trQty(r.qtyInvoiced),
        open: trQty(r.qtyOpen),
      })),
      links: { order: (id: string) => ctx.url('orders.show', { id }) },
    })
  }
}
export const pending = lineReport('pending')
export const uninvoiced = lineReport('uninvoiced')

export async function workspace(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, canOrder, canQuote, canReport] = await Promise.all([
    ctx.queries.ask(GetSalesWorkspace, {}),
    ctx.can('sales.order.create'),
    ctx.can('sales.quotation.create'),
    ctx.can('sales.report.read'),
  ])
  const orders = ctx.url('orders.index')
  return respond.view('sales::workspace', {
    data: {
      ...data,
      heldOrders: data.heldOrders.map((o) => ({ ...o, total: trMoney(o.totalLocal) })),
      approvalOrders: data.approvalOrders.map((o) => ({ ...o, total: trMoney(o.totalLocal) })),
      quotations: data.quotations.map((q) => ({ ...q, until: dmy(q.validUntil), totalText: trMoney(q.total) })),
      topCustomers: data.topCustomers.map((c) => ({ ...c, total: trMoney(c.totalLocal) })),
    },
    canOrder,
    canQuote,
    tiles: [
      {
        title: 'Bu ay satış (TRY)',
        value: trMoney(data.monthTotalLocal),
        icon: 'ti ti-chart-bar',
        trendLabel: `${data.monthOrderCount} sipariş`,
        ...(canReport ? { href: ctx.url('reports.summary') } : {}),
      },
      {
        title: 'Onay bekleyen',
        value: String(data.pendingApproval),
        icon: 'ti ti-hourglass',
        href: `${orders}?status=pending_approval`,
        highlight: data.pendingApproval > 0,
      },
      {
        title: 'Kredi blokesinde',
        value: String(data.onHold),
        icon: 'ti ti-lock',
        href: `${orders}?status=on_hold`,
        alert: data.onHold > 0,
      },
      {
        title: 'Sevk bekleyen',
        value: String(data.toDeliver),
        icon: 'ti ti-truck-delivery',
        href: canReport ? ctx.url('reports.pending') : `${orders}?status=confirmed`,
      },
      {
        title: 'Açık teklif',
        value: String(data.openQuotations),
        icon: 'ti ti-file-invoice',
        href: ctx.url('quotations.index'),
      },
    ],
    sideLinks: [
      {
        title: 'Belgeler',
        links: [
          { label: 'Satış siparişleri', href: orders },
          { label: 'Satış teklifleri', href: ctx.url('quotations.index') },
          { label: 'İade siparişleri', href: ctx.url('returns.index') },
        ],
      },
      ...(canReport
        ? [
            {
              title: 'Raporlar',
              links: reportTabs(ctx, '').map((t) => ({ label: t.label, href: t.href })),
            },
          ]
        : []),
      {
        title: 'Ana veriler',
        links: [{ label: 'Müşteri ticari ayarları', href: ctx.url('terms.index') }],
      },
    ],
    links: {
      newOrder: ctx.url('orders.new'),
      newQuotation: ctx.url('quotations.new'),
      order: (id: string) => ctx.url('orders.show', { id }),
      quotation: (id: string) => ctx.url('quotations.show', { id }),
      customer: (id: string) => `/contacts/partners/${id}`,
    },
  })
}

/** Proforma çıktısı: numara verilmemişse belgeye geri döner (numara POST ile verilir). */
type PrintableDoc = Awaited<ReturnType<typeof loadDoc>>

async function loadDoc(ctx: HttpRequestContext, kind: Kind) {
  return kind === 'quotation'
    ? await ctx.queries.ask(GetQuotation, { id: ctx.params.id! })
    : await ctx.queries.ask(GetSalesOrder, { id: ctx.params.id! })
}

/** Proforma ve A4 belge çıktısının ortak satır ve toplam görünümü. */
function printBody(doc: PrintableDoc) {
  return {
    date: dmy(doc.documentDate),
    lines: doc.lines.map((l) => ({
      type: l.type,
      code: l.variantCode,
      description: l.description,
      qty: trQty(l.qty),
      uom: l.uomCode ?? '',
      price: trPrice(l.unitPrice),
      discount: Number(l.discountPercent) > 0 ? `%${trQty(l.discountPercent)}` : '',
      subtotal: trMoney(l.subtotal),
      optional: l.isOptional,
    })),
    totals: {
      rows: [
        { label: 'Brüt', value: trMoney(String(Number(doc.totals.subtotal) + Number(doc.totals.discount))) },
        { label: 'İskonto', value: trMoney(doc.totals.discount) },
        { label: 'Matrah', value: trMoney(doc.totals.subtotal) },
        { label: 'KDV', value: trMoney(doc.totals.tax) },
        ...(Number(doc.totals.withholding) > 0
          ? [{ label: 'KDV tevkifatı', value: `−${trMoney(doc.totals.withholding)}` }]
          : []),
      ],
      grand: { label: `Genel toplam (${doc.currencyCode})`, value: trMoney(doc.totals.total) },
    },
  }
}

export function proforma(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const prefix = kind === 'quotation' ? 'quotations' : 'orders'
    const doc = await loadDoc(ctx, kind)
    if (!doc.proformaNo) return respond.redirect(ctx.url(`${prefix}.show`, { id: doc.id }))
    return respond.view('sales::proforma', {
      doc,
      kindText: kind === 'quotation' ? 'Teklif' : 'Sipariş',
      ...printBody(doc),
      links: { back: ctx.url(`${prefix}.show`, { id: doc.id }) },
    })
  }
}

/**
 * Teklif ve sipariş A4 çıktısı (Modül Kitapçığı 03 "Yazdırma"): şirket anteti şirket kartından gelir.
 * Sayfa açıldığında yazdırma kaydedilir; etkinlik akışına "Yazdırıldı" düşer.
 */
export function print(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const prefix = kind === 'quotation' ? 'quotations' : 'orders'
    const doc = await loadDoc(ctx, kind)
    const company = await ctx.commands.dispatch(kind === 'quotation' ? RecordQuotationPrint : RecordOrderPrint, {
      id: doc.id,
    })
    const extra =
      'validUntil' in doc
        ? [{ label: 'Geçerlilik', value: dmy(doc.validUntil) }]
        : [
            ...(doc.requestedDate ? [{ label: 'İstenen teslim', value: dmy(doc.requestedDate) }] : []),
            ...(doc.customerPoNo ? [{ label: 'Müşteri sipariş no', value: doc.customerPoNo }] : []),
          ]
    return respond.view('sales::print', {
      doc,
      company,
      title: kind === 'quotation' ? 'Satış teklifi' : 'Satış siparişi',
      kindText: kind === 'quotation' ? 'Teklif' : 'Sipariş',
      companyFacts: [
        ...(company.taxOffice || company.taxNumber
          ? [{ label: 'Vergi dairesi / no', value: `${company.taxOffice} ${company.taxNumber}`.trim() }]
          : []),
        ...(company.mersisNo ? [{ label: 'MERSİS no', value: company.mersisNo }] : []),
        ...(company.phone ? [{ label: 'Telefon', value: company.phone }] : []),
        ...(company.email ? [{ label: 'E-posta', value: company.email }] : []),
      ],
      extra,
      ...printBody(doc),
      links: { back: ctx.url(`${prefix}.show`, { id: doc.id }) },
    })
  }
}

/** Sipariş listesini CSV olarak verir (izin: sales.order.export; listedeki durum filtresiyle). */
export async function exportOrders(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = typeof ctx.query.status === 'string' && /^[a-z_]{1,20}$/.test(ctx.query.status) ? ctx.query.status : ''
  const data = await ctx.queries.ask(ExportSalesOrders, status ? { status } : {})
  const csv = toCsv(
    data.columns.map((c) => c.label),
    data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))
  )
  return {
    kind: 'download',
    filename: `satis-siparisleri-${today()}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: csv,
  }
}
