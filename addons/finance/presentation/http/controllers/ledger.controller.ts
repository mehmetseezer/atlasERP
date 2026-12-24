/** Cari hesaplar (Modül Kitapçığı finance, "Ekranlar ve menü · Cari"): bakiye listesi ve cari ekstre. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPartnerStatement, ListPartnerBalances } from '../../../contracts/index.ts'
import { dmy, trMoney } from '../form-errors.ts'

const DOC: Record<string, string> = {
  invoice: 'Fatura',
  invoice_cancel: 'Fatura iptali',
  payment: 'Tahsilat / ödeme',
  payment_cancel: 'Ödeme iptali',
  opening: 'Açılış',
}
const side = (v: string) => (Number(v) > 0 ? 'B' : Number(v) < 0 ? 'A' : '')
const abs = (v: string) => (v.startsWith('-') ? v.slice(1) : v)

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(ListPartnerBalances, {})
  return respond.view('finance::partners/index', {
    rows: rows.map((r) => ({
      ...r,
      debitText: trMoney(r.debit),
      creditText: trMoney(r.credit),
      balanceText: `${trMoney(abs(r.balance))} ${side(r.balance)}`.trim(),
      overdueText: Number(r.overdue) > 0 ? trMoney(r.overdue) : '–',
      last: dmy(r.lastDate),
      href: ctx.url('partners.show', { id: r.partnerId }),
    })),
  })
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const from = typeof ctx.query.from === 'string' && DATE.test(ctx.query.from) ? ctx.query.from : ''
  const to = typeof ctx.query.to === 'string' && DATE.test(ctx.query.to) ? ctx.query.to : ''
  const s = await ctx.queries.ask(GetPartnerStatement, {
    partnerId: ctx.params.id!,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  })
  return respond.view('finance::partners/show', {
    s,
    from,
    to,
    text: {
      opening: `${trMoney(abs(s.opening))} ${side(s.opening)}`.trim(),
      closing: `${trMoney(abs(s.closing))} ${side(s.closing)}`.trim(),
      debit: trMoney(s.debitTotal),
      credit: trMoney(s.creditTotal),
      period: `${from ? dmy(from) : 'Başlangıç'} – ${dmy(s.to)}`,
    },
    entries: s.entries.map((e) => ({
      ...e,
      dateText: dmy(e.date),
      dueText: dmy(e.dueDate),
      docText: DOC[e.docType] ?? e.docType,
      debitText: Number(e.debit) ? trMoney(e.debit) : '',
      creditText: Number(e.credit) ? trMoney(e.credit) : '',
      fx: e.currencyCode === 'TRY' ? '' : `${trMoney(e.amountCurrency)} ${e.currencyCode}`,
      balanceText: `${trMoney(abs(e.balance))} ${side(e.balance)}`.trim(),
    })),
    links: { index: ctx.url('partners.index'), self: ctx.url('partners.show', { id: s.partnerId }) },
  })
}
