/** Finans · Raporlar (Modül Kitapçığı finance, "Raporlar"): KDV dökümü, Ba/Bs listesi, kasa raporu, faturasız sevkler. */
import { __, translated, decimalText } from '@atlas/kernel'
import { respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CloseCashDay,
  GetCashFlow,
  GetCashReport,
  GetPartnerTurnover,
  GetVatReport,
  ListUninvoicedDispatches,
  type CashFlowAmountsDto,
  type CashFlowKindDto,
  type InvoiceTypeDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, rateLabel, str, trMoney, type FormFailure } from '../form-errors.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const ID = /^[0-9A-Za-z_-]{1,64}$/
const TYPE: Record<InvoiceTypeDto, string> = translated({
  sale: 'Satış',
  purchase: 'Alış',
  sale_return: 'Satış iadesi',
  purchase_return: 'Alış iadesi',
  freelance: 'Serbest meslek makbuzu',
  expense_slip: 'Gider pusulası',
})

/** Adres çubuğundan dönem; ters girilen uçlar yer değiştirir. */
function period(source: Readonly<Record<string, unknown>>): { from?: string; to?: string } {
  const [from, to] = [str(source.from), str(source.to)].map((v) => (DATE.test(v) ? v : ''))
  if (from && to && from > to) return { from: to, to: from }
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
}
const queryText = (values: Record<string, string>) =>
  `?${Object.entries(values)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&')}`
const csv = (name: string, header: string[], rows: string[][]): HttpResponse => ({
  kind: 'download',
  filename: `${name}.csv`,
  contentType: 'text/csv; charset=utf-8',
  body: toCsv(header, rows),
})
const periodText = (r: { from: string; to: string }) => `${dmy(r.from)} – ${dmy(r.to)}`

// --- KDV dökümü ---------------------------------------------------------------------------------

export async function vat(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetVatReport, period(ctx.query))
  const negative = r.totals.difference.startsWith('-')
  const amounts = (v: { base: string; vat: string; withheld: string }) => ({
    base: trMoney(v.base),
    vat: trMoney(v.vat),
    withheld: Number(v.withheld) ? trMoney(v.withheld) : '–',
  })
  const rows = (list: typeof r.output) =>
    list.map((v) => ({
      ...amounts(v),
      type: TYPE[v.type],
      rate: `${rateLabel(v.rate)}${v.exemptionCode ? ` · istisna ${v.exemptionCode}` : ''}`,
      count: v.count,
      declared: trMoney(v.declared),
    }))
  return respond.view('finance::reports/vat', {
    from: r.from,
    to: r.to,
    periodText: periodText(r),
    empty: r.documents.length === 0,
    tiles: [
      { title: __('Hesaplanan KDV'), value: trMoney(r.totals.output), icon: 'ti ti-arrow-up' },
      { title: __('İndirilecek KDV'), value: trMoney(r.totals.input), icon: 'ti ti-arrow-down' },
      {
        title: negative ? __('Fark (devreden yönünde)') : __('Fark (ödenecek yönünde)'),
        value: trMoney(negative ? r.totals.difference.slice(1) : r.totals.difference),
        icon: 'ti ti-receipt-2',
      },
      { title: __('Sorumlu sıfatıyla KDV (2 No.lu)'), value: trMoney(r.totals.reverseCharge), icon: 'ti ti-user-check' },
    ],
    sections: [
      { title: __('Hesaplanan KDV'), rows: rows(r.output), total: trMoney(r.totals.output) },
      { title: __('İndirilecek KDV'), rows: rows(r.input), total: trMoney(r.totals.input) },
    ],
    withholding: r.withholding.map((w) => ({ ...amounts(w), type: TYPE[w.type], code: w.code, count: w.count })),
    links: {
      self: ctx.url('reports.vat'),
      export: `${ctx.url('reports.vat-export')}${queryText({ from: r.from, to: r.to })}`,
    },
  })
}

export async function vatExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetVatReport, period(ctx.query))
  return csv(
    `kdv-dokumu-${r.from}-${r.to}`,
    [
      __('Tarih'),
      __('Fatura no'),
      __('Tür'),
      __('Cari'),
      __('KDV oranı'),
      __('Matrah (TRY)'),
      'KDV (TRY)',
      __('Tevkifat kodu'),
      __('Tevkif edilen (TRY)'),
      __('İstisna kodu'),
    ],
    r.documents.map((d) => [
      d.date,
      d.number,
      TYPE[d.type],
      d.partnerName,
      rateLabel(d.rate),
      d.base,
      d.vat,
      d.withholdingCode,
      d.withheld,
      d.exemptionCode,
    ])
  )
}

// --- Ba/Bs mutabakat listesi --------------------------------------------------------------------

function turnoverFilter(ctx: HttpRequestContext) {
  const threshold = str(ctx.query.threshold).trim()
  return {
    side: ctx.query.side === 'ba' ? ('ba' as const) : ('bs' as const),
    ...period(ctx.query),
    ...(/^\d{1,12}(?:[.,]\d{1,2})?$/.test(threshold) ? { threshold } : {}),
  }
}

export async function turnover(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetPartnerTurnover, turnoverFilter(ctx))
  const self = ctx.url('reports.turnover')
  const threshold = decimalText(r.threshold.replace(/\.00$/, ''))
  const query = (side: string) => queryText({ side, from: r.from, to: r.to, threshold })
  const canLedger = await ctx.can('finance.ledger.read')
  return respond.view('finance::reports/turnover', {
    side: r.side,
    from: r.from,
    to: r.to,
    threshold,
    periodText: periodText(r),
    tabs: [
      { label: __('Bs · satışlar'), href: `${self}${query('bs')}`, active: r.side === 'bs' },
      { label: __('Ba · alışlar'), href: `${self}${query('ba')}`, active: r.side === 'ba' },
    ],
    rows: r.rows.map((p) => ({
      name: p.partnerName || p.partnerId,
      code: p.partnerCode,
      taxNumber: p.taxNumber || '–',
      count: p.count,
      total: trMoney(p.total),
      href: canLedger ? ctx.url('partners.show', { id: p.partnerId }) : '',
    })),
    total: trMoney(r.total),
    links: { self, export: `${ctx.url('reports.turnover-export')}${query(r.side)}` },
  })
}

export async function turnoverExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetPartnerTurnover, turnoverFilter(ctx))
  return csv(
    `${r.side}-mutabakat-${r.from}-${r.to}`,
    [__('Cari kodu'), __('Cari'), 'VKN/TCKN', __('Belge sayısı'), __('KDV hariç tutar (TRY)')],
    r.rows.map((p) => [p.partnerCode, p.partnerName, p.taxNumber, String(p.count), p.total])
  )
}

// --- Kasa raporu ve gün sonu --------------------------------------------------------------------

type CashExtra = { failure?: FormFailure; saved?: string; values?: Record<string, string> }

const cashFilter = (source: Readonly<Record<string, unknown>>) => ({
  ...period(source),
  ...(ID.test(str(source.cashboxId)) ? { cashboxId: str(source.cashboxId) } : {}),
})

async function cashPage(
  ctx: HttpRequestContext,
  source: Readonly<Record<string, unknown>>,
  extra: CashExtra,
  status?: number
): Promise<HttpResponse> {
  const { cashboxId = '', ...range } = cashFilter(source)
  const [r, canClose] = await Promise.all([ctx.queries.ask(GetCashReport, range), ctx.can('finance.cash.manage')])
  const shown = r.cashboxes.filter((b) => (cashboxId ? b.cashboxId === cashboxId : b.isActive || b.days.length))
  const options = r.cashboxes.map((b) => ({ value: b.cashboxId, label: `${b.code} · ${b.name}` }))
  return respond.view(
    'finance::reports/cash',
    {
      from: r.from,
      to: r.to,
      cashboxId,
      periodText: periodText(r),
      options,
      canClose: canClose && options.length > 0,
      values: {
        closeCashboxId: cashboxId || (shown[0]?.cashboxId ?? ''),
        date: r.to,
        counted: '',
        note: '',
        ...extra.values,
      },
      boxes: shown.map((b) => ({
        title: `${b.code} · ${b.name}`,
        currency: b.currencyCode,
        opening: trMoney(b.opening),
        totalIn: trMoney(b.totalIn),
        totalOut: trMoney(b.totalOut),
        closing: trMoney(b.closing),
        href: `${ctx.url('cashboxes.show', { id: b.cashboxId })}${queryText({ from: r.from, to: r.to })}`,
        days: b.days.map((d) => ({
          date: dmy(d.date),
          opening: trMoney(d.opening),
          in: trMoney(d.totalIn),
          out: trMoney(d.totalOut),
          closing: trMoney(d.closing),
          counted: d.count ? trMoney(d.count.counted) : '–',
          difference: d.count ? trMoney(d.count.difference) : '–',
          off: !!d.count && Number(d.count.difference) !== 0,
          note: d.count?.note ?? '',
          stale: d.count?.stale ?? false,
        })),
      })),
      links: {
        self: ctx.url('reports.cash'),
        close: ctx.url('reports.cash-close'),
        export: `${ctx.url('reports.cash-export')}${queryText({ from: r.from, to: r.to, cashboxId })}`,
      },
      ...(extra.failure ? { failure: extra.failure } : {}),
      ...(extra.saved ? { saved: extra.saved } : {}),
    },
    status
  )
}

export const cash = (ctx: HttpRequestContext) =>
  cashPage(ctx, ctx.query, ctx.query.saved === '1' ? { saved: __('Gün sonu kaydedildi.') } : {})

export async function cashExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetCashReport, cashFilter(ctx.query))
  return csv(
    `kasa-raporu-${r.from}-${r.to}`,
    [
      __('Kasa kodu'),
      __('Kasa'),
      __('Para birimi'),
      __('Tarih'),
      __('Açılış'),
      __('Giriş'),
      __('Çıkış'),
      __('Kapanış'),
      __('Sayılan'),
      __('Fark'),
      __('Açıklama'),
      __('Sayımdan sonra değişti'),
    ],
    r.cashboxes.flatMap((b) =>
      b.days.map((d) => [
        b.code,
        b.name,
        b.currencyCode,
        d.date,
        d.opening,
        d.totalIn,
        d.totalOut,
        d.closing,
        d.count?.counted ?? '',
        d.count?.difference ?? '',
        d.count?.note ?? '',
        d.count?.stale ? __('Evet') : '',
      ])
    )
  )
}

export async function closeDay(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = Object.fromEntries(
    ['closeCashboxId', 'date', 'counted', 'note'].map((k) => [k, str(ctx.body[k]).trim()])
  )
  // Dönem ve kasa süzgeci sayımdan sonra korunur; sayılan gün dönemin dışındaysa dönem ona uzatılır.
  const view = { ...cashFilter(ctx.body) }
  try {
    await ctx.commands.dispatch(CloseCashDay, {
      cashboxId: values.closeCashboxId!,
      date: values.date!,
      counted: values.counted!,
      ...(values.note ? { note: values.note } : {}),
    })
    const date = values.date!
    const from = view.from && view.from > date ? date : (view.from ?? '')
    const to = view.to && view.to < date ? date : (view.to ?? '')
    const query = queryText({ from, to, cashboxId: view.cashboxId ?? '', saved: '1' })
    return respond.redirect(`${ctx.url('reports.cash')}${query}`)
  } catch (error) {
    return cashPage(ctx, ctx.body, { failure: formFailure(error), values }, 422)
  }
}

// --- Faturalanmamış sevkler ---------------------------------------------------------------------

export async function dispatches(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(ListUninvoicedDispatches, {})
  return respond.view('finance::reports/dispatches', {
    available: r.available,
    dueDays: r.dueDays,
    overdueCount: r.overdueCount,
    rows: r.rows.map((d) => ({
      no: d.dispatchNo,
      date: dmy(d.date),
      partner: d.partnerName || d.partnerId,
      source: d.sourceNo,
      href: d.href,
      days: d.days,
      overdue: d.overdue,
    })),
  })
}

// --- Nakit akış ---------------------------------------------------------------------------------

const FLOW: ReadonlyArray<{ key: CashFlowKindDto; label: string; sign: '+' | '−' }> = translated([
  { key: 'receivables', label: 'Müşteri alacakları', sign: '+' },
  { key: 'instruments_in', label: 'Alınan çek, senet', sign: '+' },
  { key: 'payables', label: 'Satıcı borçları', sign: '−' },
  { key: 'instruments_out', label: 'Verilen çek, senet', sign: '−' },
  { key: 'requests', label: 'Ödeme talepleri', sign: '−' },
  { key: 'planned', label: 'Düzenli ödemeler', sign: '−' },
])
const flowFilter = (ctx: HttpRequestContext) => ({
  unit: ctx.query.unit === 'month' ? ('month' as const) : ('week' as const),
  withOverdue: ctx.query.overdue !== '0',
})

export async function cashFlow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetCashFlow, flowFilter(ctx))
  const self = ctx.url('reports.cash-flow')
  const link = (unit: string, overdue: boolean) => `${self}${queryText({ unit, overdue: overdue ? '1' : '0' })}`
  const money = (v: string) => (Number(v) ? trMoney(v) : '–')
  const row = (label: string, amounts: CashFlowAmountsDto) => ({ label, cells: FLOW.map((f) => money(amounts[f.key])) })
  const first = r.periods.find((p) => p.closing?.startsWith('-'))
  return respond.view('finance::reports/cash-flow', {
    tabs: [
      { label: __('Haftalık'), href: link('week', r.withOverdue), active: r.unit === 'week' },
      { label: __('Aylık'), href: link('month', r.withOverdue), active: r.unit === 'month' },
    ],
    overdueLink: { text: r.withOverdue ? __('Gecikenleri çıkar') : __('Gecikenleri kat'), href: link(r.unit, !r.withOverdue) },
    withOverdue: r.withOverdue,
    opening: r.opening === null ? __('Görme izniniz yok') : `${trMoney(r.opening)} TRY`,
    visible: r.opening !== null,
    warning: first ? __('Tahmini bakiye {to} sonunda eksiye düşüyor: {closing} TRY.', { to: dmy(first.to), closing: trMoney(first.closing!) }) : '',
    oldRates: r.oldRates.length ? __('{oldRates} için bugünün kuru yok; bu tutarlar belge kuruyla çevrildi.', { oldRates: r.oldRates.join(', ') }) : '',
    columns: FLOW.map((f) => `${f.label} (${f.sign})`),
    overdue: row(__('Vadesi geçmiş'), r.overdue),
    later: row(__('Sonrası'), r.later),
    rows: r.periods.map((p) => ({ ...row(`${dmy(p.from)} – ${dmy(p.to)}`, p.amounts), net: trMoney(p.net), closing: p.closing === null ? '' : trMoney(p.closing), low: !!p.closing?.startsWith('-') })),
    links: { export: `${ctx.url('reports.cash-flow-export')}${queryText({ unit: r.unit, overdue: r.withOverdue ? '1' : '0' })}` },
  })
}

export async function cashFlowExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetCashFlow, flowFilter(ctx))
  return csv(
    'nakit-akis',
    [__('Başlangıç'), __('Bitiş'), ...FLOW.map((f) => f.label), __('Net'), __('Tahmini bakiye')],
    r.periods.map((p) => [p.from, p.to, ...FLOW.map((f) => p.amounts[f.key]), p.net, p.closing ?? ''])
  )
}
