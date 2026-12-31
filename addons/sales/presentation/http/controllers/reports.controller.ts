/**
 * Satış raporları ve proforma çıktısı (Modül Kitapçığı sales,
 * "Raporlar" ve iş kuralı 12).
 */
import { __, translated } from '@atlas/kernel'
import { localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportSalesOrders,
  GetOrderAging,
  GetPendingDeliveries,
  GetQuotation,
  GetQuotationOutcomes,
  GetSalesOrder,
  GetSalesSummary,
  GetTargetPerformance,
  GetUninvoicedDeliveries,
  RecordOrderPrint,
  RecordQuotationPrint,
  type OutcomeCountsDto,
  type OutcomeGroup,
  type SalesSummaryDto,
} from '../../../contracts/index.ts'
import { dmy, marginText, trMoney, trPrice, trQty } from '../../../application/format.ts'
import type { Kind } from './documents.controller.ts'

const today = () => localDate(new Date())
const monthStart = () => `${today().slice(0, 8)}01`
const ISO = /^\d{4}-\d{2}-\d{2}$/

const GROUPS: Record<SalesSummaryDto['groupBy'], string> = translated({
  customer: 'Müşteri',
  rep: 'Satış temsilcisi',
  team: 'Satış ekibi',
  product: 'Ürün',
  month: 'Ay',
})
const DELIVERY: Record<string, string> = translated({ none: 'Sevk edilmedi', partial: 'Kısmi sevk', full: 'Sevk edildi' })
const INVOICE: Record<string, string> = translated({ none: 'Faturalanmadı', partial: 'Kısmi fatura', full: 'Faturalandı' })

/** Rapor sayfalarının ortak sekmeleri (D365'te rapor menüsü). */
export function reportTabs(ctx: HttpRequestContext, active: string) {
  return [
    { label: __('Satış özeti'), href: ctx.url('reports.summary'), active: active === 'summary' },
    { label: __('Teklif sonuçları'), href: ctx.url('reports.quotations'), active: active === 'quotations' },
    { label: __('Hedef gerçekleşme'), href: ctx.url('reports.targets'), active: active === 'targets' },
    { label: __('Açık sipariş yaşlandırma'), href: ctx.url('reports.aging'), active: active === 'aging' },
    { label: __('Sevk bekleyen'), href: ctx.url('reports.pending'), active: active === 'pending' },
    { label: __('Faturalanmamış sevkiyat'), href: ctx.url('reports.uninvoiced'), active: active === 'uninvoiced' },
  ]
}

const MONTH_NAMES = translated(['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'])

/** Hedef gerçekleşme: ekip ya da kişi bazında yıllık toplam ve seçilen kaydın ayları. */
export async function targets(ctx: HttpRequestContext): Promise<HttpResponse> {
  const thisYear = Number(today().slice(0, 4))
  const asked = Number(ctx.query.year)
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : thisYear
  const scope = ctx.query.scope === 'user' ? 'user' : 'team'
  const data = await ctx.queries.ask(GetTargetPerformance, { year, scope })
  return respond.view('sales::reports/targets', {
    tabs: reportTabs(ctx, 'targets'),
    values: { year: String(year), scope },
    scopeLabel: scope === 'team' ? __('Satış ekibi') : __('Satış temsilcisi'),
    monthNames: MONTH_NAMES,
    rows: data.rows.map((r) => ({
      label: r.label,
      target: Number(r.target) > 0 ? trMoney(r.target) : '',
      actual: trMoney(r.actual),
      percent: r.percent ? `%${trQty(r.percent)}` : '',
      reached: r.percent !== '' && Number(r.percent) >= 100,
      months: r.months.map((m) => ({ target: Number(m.target) > 0 ? trMoney(m.target) : '–', actual: trMoney(m.actual) })),
    })),
    options: {
      scopes: [
        { value: 'team', label: __('Satış ekibi') },
        { value: 'user', label: __('Satış temsilcisi') },
      ],
    },
    links: { action: ctx.url('reports.targets'), manage: (await ctx.can('sales.target.read')) ? ctx.url('targets.index') : '' },
  })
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
      margin: marginText(r.margin),
    })),
    showMargin: data.showMargin,
    missingCostCount: data.missingCostCount,
    totals: {
      margin: marginText(data.totals.margin),
      count: data.totals.orderCount,
      net: trMoney(data.totals.netLocal),
      total: trMoney(data.totals.totalLocal),
    },
    period: `${dmy(from)} – ${dmy(to)}`,
    options: { groups: Object.entries(GROUPS).map(([value, label]) => ({ value, label })) },
    links: { action: ctx.url('reports.summary') },
  })
}

const OUTCOME_GROUPS: Record<OutcomeGroup, string> = translated({ rep: 'Satış temsilcisi', customer: 'Müşteri', month: 'Ay' })

/** Teklif sonuçları: kazanma oranı ve kayıp nedenleri; varsayılan dönem son üç ay */
export async function quotations(ctx: HttpRequestContext): Promise<HttpResponse> {
  const q = (k: string) => (typeof ctx.query[k] === 'string' ? (ctx.query[k] as string) : '')
  const start = new Date(`${today().slice(0, 7)}-01T00:00:00Z`)
  start.setUTCMonth(start.getUTCMonth() - 2)
  const from = ISO.test(q('from')) ? q('from') : start.toISOString().slice(0, 10)
  const to = ISO.test(q('to')) ? q('to') : today()
  const groupBy = (q('groupBy') in OUTCOME_GROUPS ? q('groupBy') : 'rep') as OutcomeGroup
  const data = await ctx.queries.ask(GetQuotationOutcomes, { from, to, groupBy })
  const row = (label: string, r: OutcomeCountsDto) => ({ ...r, label, rate: r.winPercent === null ? '–' : `%${r.winPercent}`, sentText: trMoney(r.sentLocal), wonText: trMoney(r.wonLocal) })
  const totals = row(__('Toplam'), data.totals)
  return respond.view('sales::reports/quotations', {
    tabs: reportTabs(ctx, 'quotations'),
    values: { from, to, groupBy },
    groupLabel: OUTCOME_GROUPS[groupBy],
    period: `${dmy(from)} – ${dmy(to)}`,
    rows: data.rows.map((r) => row(groupBy === 'month' ? dmy(r.label) : r.label, r)),
    totals,
    tiles: [
      { title: __('Kazanma oranı'), value: totals.rate, icon: 'ti ti-trophy', trendLabel: __('{won} kazanıldı, {lost} kaybedildi, {expired} süresi doldu', { won: totals.won, lost: totals.lost, expired: totals.expired }) },
      { title: __('Kazanılan (TRY)'), value: totals.wonText, icon: 'ti ti-circle-check' },
      { title: __('Yanıt bekleyen'), value: String(totals.open), icon: 'ti ti-hourglass', href: `${ctx.url('quotations.index')}?status=sent` },
    ],
    reasons: data.reasons.map((r) => ({ name: r.name, count: r.count, total: trMoney(r.totalLocal) })),
    options: { groups: Object.entries(OUTCOME_GROUPS).map(([value, label]) => ({ value, label })) },
    links: { action: ctx.url('reports.quotations') },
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
      title: kind === 'pending' ? __('Sevk bekleyen siparişler') : __('Faturalanmamış sevkiyatlar'),
      openLabel: kind === 'pending' ? __('Kalan sevk') : __('Faturalanacak'),
      empty:
        kind === 'pending'
          ? __('Onaylı siparişlerde sevk edilmemiş ürün satırı yok.')
          : __('Sevk edilip faturalanmamış ürün satırı yok.'),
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
        { label: __('Brüt'), value: trMoney(String(Number(doc.totals.subtotal) + Number(doc.totals.discount))) },
        { label: __('İskonto'), value: trMoney(doc.totals.discount) },
        { label: __('Matrah'), value: trMoney(doc.totals.subtotal) },
        { label: __('KDV'), value: trMoney(doc.totals.tax) },
        ...(Number(doc.totals.withholding) > 0
          ? [{ label: __('KDV tevkifatı'), value: `−${trMoney(doc.totals.withholding)}` }]
          : []),
      ],
      grand: { label: __('Genel toplam ({currencyCode})', { currencyCode: doc.currencyCode }), value: trMoney(doc.totals.total) },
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
      kindText: kind === 'quotation' ? __('Teklif') : __('Sipariş'),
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
        ? [{ label: __('Geçerlilik'), value: dmy(doc.validUntil) }]
        : [
            ...(doc.requestedDate ? [{ label: __('İstenen teslim'), value: dmy(doc.requestedDate) }] : []),
            ...(doc.customerPoNo ? [{ label: __('Müşteri sipariş no'), value: doc.customerPoNo }] : []),
          ]
    return respond.view('sales::print', {
      doc,
      company,
      title: kind === 'quotation' ? __('Satış teklifi') : __('Satış siparişi'),
      kindText: kind === 'quotation' ? __('Teklif') : __('Sipariş'),
      companyFacts: [
        ...(company.taxOffice || company.taxNumber
          ? [{ label: __('Vergi dairesi / no'), value: `${company.taxOffice} ${company.taxNumber}`.trim() }]
          : []),
        ...(company.mersisNo ? [{ label: __('MERSİS no'), value: company.mersisNo }] : []),
        ...(company.phone ? [{ label: __('Telefon'), value: company.phone }] : []),
        ...(company.email ? [{ label: __('E-posta'), value: company.email }] : []),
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
