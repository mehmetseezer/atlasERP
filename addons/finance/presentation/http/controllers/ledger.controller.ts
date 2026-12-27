/** Cari hesaplar (Modül Kitapçığı finance, "Ekranlar ve menü · Cari"): bakiye listesi, cari ekstre ve yaşlandırma. */
import { __, translated } from '@atlas/kernel'
import { gridPage, localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetAgingReport,
  GetOpenItems,
  GetPartnerStatement,
  ListPartnerBalances,
  ListSettlements,
  ReconcileEntries,
  ReconcilePartner,
  UndoReconciliation,
  type AgingAmountsDto,
  type OpenItemDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { invoiceHref, settlementRows } from '../settlements.ts'

const DOC: Record<string, string> = translated({
  invoice: 'Fatura',
  invoice_cancel: 'Fatura iptali',
  payment: 'Tahsilat / ödeme',
  payment_cancel: 'Ödeme iptali',
  instrument: 'Çek / senet',
  instrument_return: 'Çek / senet iadesi, karşılıksız',
  instrument_cancel: 'Çek / senet bordrosu iptali',
  opening: 'Açılış',
  fx_difference: 'Kur farkı',
  fx_difference_cancel: 'Kur farkı iptali',
})
const docText = (i: OpenItemDto) =>
  i.invoiceType === 'sale_return' || i.invoiceType === 'purchase_return'
    ? __('İade faturası')
    : (DOC[i.docType] ?? i.docType)
const side = (v: string) => (Number(v) > 0 ? 'B' : Number(v) < 0 ? 'A' : '')
const abs = (v: string) => (v.startsWith('-') ? v.slice(1) : v)

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(ListPartnerBalances, {})
  return respond.view('finance::partners/index', {
    ...gridPage(
      ctx.query,
      rows.map((r) => ({
        ...r,
        debitText: trMoney(r.debit),
        creditText: trMoney(r.credit),
        balanceText: `${trMoney(abs(r.balance))} ${side(r.balance)}`.trim(),
        overdueText: Number(r.overdue) > 0 ? trMoney(r.overdue) : '–',
        last: dmy(r.lastDate),
        href: ctx.url('partners.show', { id: r.partnerId }),
      })),
      [
        { value: 'partnerName', label: __('Cari') },
        { value: 'partnerCode', label: __('Cari kodu') },
      ]
    ),
    links: { export: ctx.url('partners.export') },
  })
}

const csv = (name: string, header: string[], rows: string[][]): HttpResponse => ({
  kind: 'download',
  filename: `${name}-${localDate(new Date())}.csv`,
  contentType: 'text/csv; charset=utf-8',
  body: toCsv(header, rows),
})

export async function exportList(ctx: HttpRequestContext): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(ListPartnerBalances, {})
  return csv(
    'cari-hesaplar',
    [__('Cari kodu'), __('Cari'), __('Borç'), __('Alacak'), __('Bakiye'), __('Vadesi geçen'), __('Son hareket')],
    rows.map((r) => [r.partnerCode, r.partnerName, r.debit, r.credit, r.balance, r.overdue, r.lastDate])
  )
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const dateOf = (v: unknown) => (DATE.test(str(v)) ? str(v) : '')

// --- Yaşlandırma --------------------------------------------------------------------------------

const AGING: ReadonlyArray<{ key: keyof AgingAmountsDto; label: string }> = translated([
  { key: 'notDue', label: 'Vadesi gelmemiş' },
  { key: 'd30', label: '1–30 gün' },
  { key: 'd60', label: '31–60 gün' },
  { key: 'd90', label: '61–90 gün' },
  { key: 'over90', label: '90+ gün' },
  { key: 'total', label: 'Açık fatura' },
  { key: 'unapplied', label: 'Düşülecek' },
  { key: 'net', label: 'Net' },
])

function agingFilter(ctx: HttpRequestContext) {
  const side = ctx.query.side === 'payable' ? ('payable' as const) : ('receivable' as const)
  const asOf = dateOf(ctx.query.asOf)
  return { side, ...(asOf ? { asOf } : {}) }
}

export async function aging(ctx: HttpRequestContext): Promise<HttpResponse> {
  const filter = agingFilter(ctx)
  const report = await ctx.queries.ask(GetAgingReport, filter)
  const self = ctx.url('aging.index')
  const query = (side: string) => `?side=${side}${filter.asOf ? `&asOf=${filter.asOf}` : ''}`
  const cells = (a: AgingAmountsDto) =>
    AGING.map(({ key }) => ({
      text: Number(a[key]) ? trMoney(a[key]) : '–',
      strong: key === 'net',
      late: key === 'over90' && Number(a[key]) > 0,
    }))
  return respond.view('finance::partners/aging', {
    side: report.side,
    asOf: report.asOf,
    asOfText: dmy(report.asOf),
    title: report.side === 'receivable' ? __('Alacak yaşlandırma') : __('Borç yaşlandırma'),
    tabs: [
      { label: __('Alacaklar'), href: `${self}${query('receivable')}`, active: report.side === 'receivable' },
      { label: __('Borçlar'), href: `${self}${query('payable')}`, active: report.side === 'payable' },
    ],
    columns: AGING.map((c) => c.label),
    tiles: AGING.slice(0, 5).map((c) => ({
      title: c.label,
      value: trMoney(report.totals[c.key]),
      icon: 'ti ti-calendar-stats',
      alert: c.key === 'over90' && Number(report.totals.over90) > 0,
    })),
    rows: report.rows.map((r) => ({
      partner: r.partnerName || r.partnerId,
      code: r.partnerCode,
      oldest: r.oldestDays,
      href: `${ctx.url('partners.show', { id: r.partnerId })}#open-items`,
      cells: cells(r),
    })),
    totals: cells(report.totals),
    links: { self, export: `${ctx.url('aging.export')}${query(report.side)}` },
  })
}

export async function agingExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const report = await ctx.queries.ask(GetAgingReport, agingFilter(ctx))
  return csv(
    `${report.side === 'receivable' ? 'alacak' : 'borc'}-yaslandirma-${report.asOf}`,
    [__('Cari kodu'), __('Cari'), ...AGING.map((c) => c.label), __('En eski gecikme (gün)')],
    report.rows.map((r) => [r.partnerCode, r.partnerName, ...AGING.map((c) => r[c.key]), String(r.oldestDays)])
  )
}

// --- Cari ekstre --------------------------------------------------------------------------------

function statementFilter(ctx: HttpRequestContext) {
  const [from, to] = [dateOf(ctx.query.from), dateOf(ctx.query.to)]
  const currencyCode = /^[A-Z]{3}$/.test(str(ctx.query.currency)) ? str(ctx.query.currency) : ''
  return {
    partnerId: ctx.params.id!,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(currencyCode ? { currencyCode } : {}),
  }
}

export async function statementExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const s = await ctx.queries.ask(GetPartnerStatement, statementFilter(ctx))
  const edge = (label: string, date: string, balance: string) => [date, label, '', '', '', '', '', '', '', balance]
  return csv(
    `cari-ekstre-${s.partnerCode || s.partnerId}`,
    [
      __('Tarih'),
      __('Belge türü'),
      __('Belge no'),
      __('Açıklama'),
      __('Vade'),
      __('Borç ({currencyCode})', { currencyCode: s.currencyCode }),
      __('Alacak ({currencyCode})', { currencyCode: s.currencyCode }),
      __('Belge para birimi'),
      __('Belge tutarı'),
      __('Bakiye ({currencyCode})', { currencyCode: s.currencyCode }),
    ],
    [
      edge(__('Açılış'), s.from, s.opening),
      ...s.entries.map((e) => [
        e.date,
        DOC[e.docType] ?? e.docType,
        e.docNo,
        e.description,
        e.dueDate,
        e.debit,
        e.credit,
        e.currencyCode,
        e.amountCurrency,
        e.balance,
      ]),
      edge(__('Kapanış'), s.to, s.closing),
    ]
  )
}

const SAVED: Record<string, string> = translated({
  settled: 'Açık tahsilat ve ödemeler faturalara dağıtıldı.',
  none: 'Dağıtılacak tahsilat/ödeme ya da karşılığında açık fatura yok.',
  matched: 'Seçilen hareketler kapatıldı.',
  undo: 'Kapatma geri alındı.',
})

export const show = (ctx: HttpRequestContext) => page(ctx, {})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; values?: Record<string, string> },
  status?: number
): Promise<HttpResponse> {
  const filter = statementFilter(ctx)
  const { partnerId, from = '', to = '', currencyCode = '' } = filter
  const [s, open, settlements, canSettle] = await Promise.all([
    ctx.queries.ask(GetPartnerStatement, filter),
    ctx.queries.ask(GetOpenItems, { partnerId }),
    ctx.queries.ask(ListSettlements, { partnerId }),
    ctx.can('finance.payment.post'),
  ])
  // Elle kapatma hareket bazındadır; faturanın taksitleri tek seçenekte toplanır.
  const entryOptions = (wanted: 'debit' | 'credit') =>
    [...new Map(open.filter((i) => i.side === wanted).map((i) => [i.entryId, i])).values()].map((i) => ({
      value: i.entryId,
      label: `${i.docNo} · ${i.currencyCode}`,
      sublabel: `${docText(i)} · ${dmy(i.date)}`,
    }))
  const saved = SAVED[str(ctx.query.saved)]
  return respond.view(
    'finance::partners/show',
    {
      s,
      ...(saved ? { saved } : {}),
      ...extra,
      values: extra.values ?? {},
      canSettle,
      openItems: open.map((i) => ({
        docText: docText(i),
        no: i.docNo,
        href: i.docType === 'invoice' ? invoiceHref(i.docId, i.invoiceType) : '',
        due: i.docType === 'payment' ? '–' : dmy(i.dueDate),
        debit: i.side === 'debit' ? `${trMoney(i.residual)} ${i.currencyCode}` : '',
        credit: i.side === 'credit' ? `${trMoney(i.residual)} ${i.currencyCode}` : '',
      })),
      debitOptions: entryOptions('debit'),
      creditOptions: entryOptions('credit'),
      settlements: settlementRows(settlements),
      from,
      to,
      currency: currencyCode,
      currencyOptions: s.currencies.map((c) => ({ value: c.currencyCode, label: c.currencyCode })),
      // Yalnızca yerel parayla çalışan caride para birimi tablosu tekrar olur.
      currencies: s.currencies.some((c) => c.currencyCode !== 'TRY')
        ? s.currencies.map((c) => ({
            code: c.currencyCode,
            opening: `${trMoney(abs(c.opening))} ${side(c.opening)}`.trim(),
            debit: trMoney(c.debit),
            credit: trMoney(c.credit),
            closing: `${trMoney(abs(c.closing))} ${side(c.closing)}`.trim(),
          }))
        : [],
      text: {
        opening: `${trMoney(abs(s.opening))} ${side(s.opening)}`.trim(),
        closing: `${trMoney(abs(s.closing))} ${side(s.closing)}`.trim(),
        debit: trMoney(s.debitTotal),
        credit: trMoney(s.creditTotal),
        period: `${from ? dmy(from) : __('Başlangıç')} – ${dmy(s.to)}`,
      },
      entries: s.entries.map((e) => ({
        ...e,
        dateText: dmy(e.date),
        dueText: dmy(e.dueDate),
        docText: DOC[e.docType] ?? e.docType,
        debitText: Number(e.debit) ? trMoney(e.debit) : '',
        creditText: Number(e.credit) ? trMoney(e.credit) : '',
        fx: e.currencyCode === s.currencyCode ? '' : `${trMoney(e.amountCurrency)} ${e.currencyCode}`,
        balanceText: `${trMoney(abs(e.balance))} ${side(e.balance)}`.trim(),
      })),
      links: {
        index: ctx.url('partners.index'),
        self: ctx.url('partners.show', { id: s.partnerId }),
        export: `${ctx.url('partners.statement-export', { id: s.partnerId })}?${new URLSearchParams({ from, to, currency: currencyCode })}`,
        settle: ctx.url('partners.settle', { id: s.partnerId }),
        match: ctx.url('partners.match', { id: s.partnerId }),
        undo: (settlementId: string) => ctx.url('partners.undo', { id: s.partnerId, settlementId }),
      },
    },
    status
  )
}

const back = (ctx: HttpRequestContext, saved: string) =>
  respond.redirect(`${ctx.url('partners.show', { id: ctx.params.id! })}?saved=${saved}#open-items`)

/** Açık tahsilat ve ödemeleri faturalara FIFO ile dağıtır. */
export async function settle(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const { matched } = await ctx.commands.dispatch(ReconcilePartner, { partnerId: ctx.params.id! })
    return back(ctx, matched ? 'settled' : 'none')
  } catch (error) {
    return page(ctx, { failure: formFailure(error) }, 422)
  }
}

/** İki hareketi elle kapatır (avans iadesi, mahsup). */
export async function match(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    debitEntryId: str(ctx.body.debitEntryId),
    creditEntryId: str(ctx.body.creditEntryId),
    amount: str(ctx.body.amount),
  }
  try {
    await ctx.commands.dispatch(ReconcileEntries, values)
    return back(ctx, 'matched')
  } catch (error) {
    return page(ctx, { failure: formFailure(error), values }, 422)
  }
}

export async function undo(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(UndoReconciliation, { id: ctx.params.settlementId! })
    return back(ctx, 'undo')
  } catch (error) {
    return page(ctx, { failure: formFailure(error) }, 422)
  }
}
