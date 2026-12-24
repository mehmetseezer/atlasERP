/** Cari hesaplar (Modül Kitapçığı finance, "Ekranlar ve menü · Cari"): bakiye listesi ve cari ekstre. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetOpenItems,
  GetPartnerStatement,
  ListPartnerBalances,
  ListSettlements,
  ReconcileEntries,
  ReconcilePartner,
  UndoReconciliation,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { settlementRows } from '../settlements.ts'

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

const SAVED: Record<string, string> = {
  settled: 'Açık tahsilat ve ödemeler faturalara dağıtıldı.',
  none: 'Dağıtılacak tahsilat/ödeme ya da karşılığında açık fatura yok.',
  matched: 'Seçilen hareketler kapatıldı.',
  undo: 'Kapatma geri alındı.',
}

export const show = (ctx: HttpRequestContext) => page(ctx, {})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; values?: Record<string, string> },
  status?: number
): Promise<HttpResponse> {
  const from = typeof ctx.query.from === 'string' && DATE.test(ctx.query.from) ? ctx.query.from : ''
  const to = typeof ctx.query.to === 'string' && DATE.test(ctx.query.to) ? ctx.query.to : ''
  const partnerId = ctx.params.id!
  const [s, open, settlements, canSettle] = await Promise.all([
    ctx.queries.ask(GetPartnerStatement, { partnerId, ...(from ? { from } : {}), ...(to ? { to } : {}) }),
    ctx.queries.ask(GetOpenItems, { partnerId }),
    ctx.queries.ask(ListSettlements, { partnerId }),
    ctx.can('finance.payment.post'),
  ])
  // Elle kapatma hareket bazındadır; faturanın taksitleri tek seçenekte toplanır.
  const entryOptions = (wanted: 'debit' | 'credit') =>
    [...new Map(open.filter((i) => i.side === wanted).map((i) => [i.entryId, i])).values()].map((i) => ({
      value: i.entryId,
      label: `${i.docNo} · ${i.currencyCode}`,
      sublabel: `${DOC[i.docType]} · ${dmy(i.date)}`,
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
        docText: DOC[i.docType] ?? i.docType,
        no: i.docNo,
        due: i.docType === 'payment' ? '–' : dmy(i.dueDate),
        debit: i.side === 'debit' ? `${trMoney(i.residual)} ${i.currencyCode}` : '',
        credit: i.side === 'credit' ? `${trMoney(i.residual)} ${i.currencyCode}` : '',
      })),
      debitOptions: entryOptions('debit'),
      creditOptions: entryOptions('credit'),
      settlements: settlementRows(settlements),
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
      links: {
        index: ctx.url('partners.index'),
        self: ctx.url('partners.show', { id: s.partnerId }),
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
