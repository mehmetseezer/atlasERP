/** Genel muhasebe · Defterler · Defter mutabakatı: cari, kasa ve banka hesapları finansla tutuyor mu (ADR-0082). */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetReconciliation, type ReconciliationRowDto } from '../../../contracts/index.ts'
import { balanceText, dmy, str } from '../form-errors.ts'

const MAX_ROWS = 100
const sourcePage = (r: ReconciliationRowDto) => (r.id ? { partner: `/finance/partners/${r.id}`, cashbox: `/finance/cashboxes/${r.id}`, bank: `/finance/bank-accounts/${r.id}` }[r.kind] : '')

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const given = str(ctx.query.date)
  const date = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(given) ? given : localDate(new Date())
  const r = await ctx.queries.ask(GetReconciliation, { date })
  return respond.view('accounting::reconciliation/show', {
    date,
    dateText: dmy(r.date),
    financeHidden: r.financeHidden,
    moneyHidden: r.moneyHidden && !r.financeHidden,
    failedEvents: r.failedEvents,
    groups: r.groups.map((g) => ({
      title: g.key === 'partners' ? __('Cari hesaplar') : __('Kasa ve banka'),
      accounts: g.accountCodes.join(', '),
      ledger: balanceText(g.ledger),
      source: balanceText(g.source),
      difference: balanceText(g.difference),
      count: g.rowCount,
      ok: !g.rows.length,
      balanced: g.key === 'money' && !!g.rows.length && !Number(g.difference),
      more: Math.max(0, g.rows.length - MAX_ROWS),
      rows: g.rows.slice(0, MAX_ROWS).map((row) => ({
        code: row.code,
        name: row.id ? row.name : row.kind === 'partner' ? __('Carisi belirtilmemiş satırlar') : __('Kasası ya da bankası belirtilmemiş satırlar'),
        href: sourcePage(row),
        ledger: balanceText(row.ledger),
        source: balanceText(row.source),
        difference: balanceText(row.difference),
        entries: row.entries.map((e) => ({ number: e.number, date: dmy(e.date), amount: balanceText(e.amount), href: ctx.url('entries.show', { id: e.id }) })),
        moreEntries: row.entryCount - row.entries.length,
      })),
    })),
    links: { self: ctx.url('reports.reconciliation'), postings: ctx.url('postings.index') },
  })
}
