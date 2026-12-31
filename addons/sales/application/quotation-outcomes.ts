/** Teklif sonuçları raporu (ADR-0070): kazanma oranı ve kayıp nedenleri. Teklif tarihi esas alınır. */
import { Money, __ } from '@atlas/kernel'
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetQuotationOutcomes, type OutcomeCountsDto, type OutcomeGroup, type QuotationOutcomesDto } from '../contracts/index.ts'
import { winRate } from '../domain/progress.ts'
import { quotationState } from '../domain/sales.ts'
import { LOCAL_CURRENCY, type SalesDeps } from './deps.ts'
import { DATE, customerNames, documentScope, today } from './documents.ts'
import type { QuotationRow } from './rows.ts'

const money = (t: string) => Money.parse(t || '0', LOCAL_CURRENCY)
const sum = (rows: readonly QuotationRow[]) => rows.reduce((s, q) => s.add(money(q.total_local)), Money.zero(LOCAL_CURRENCY)).toDecimalString()

function counts(rows: readonly QuotationRow[], day: string): OutcomeCountsDto {
  const by = Map.groupBy(rows, (q) => quotationState(q.status, q.valid_until, day))
  const n = (state: string) => by.get(state as never)?.length ?? 0
  const [won, lost, expired] = [n('won'), n('lost'), n('expired')]
  return {
    sent: rows.length,
    open: n('sent'),
    won,
    lost,
    expired,
    winPercent: winRate(won, lost, expired),
    sentLocal: sum(rows),
    wonLocal: sum(by.get('won') ?? []),
  }
}

export function quotationOutcomeQueryHandlers(deps: SalesDeps) {
  const report: QueryHandlerRegistration<{ from: string; to: string; groupBy: OutcomeGroup }, QuotationOutcomesDto> = {
    query: GetQuotationOutcomes,
    access: { permission: 'sales.report.read' },
    validate(input) {
      const r = new InputReader(input)
      const from = r.text('from', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const to = r.text('to', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const groupBy = r.text('groupBy') || 'rep'
      if (!['rep', 'customer', 'month'].includes(groupBy)) r.issues.push({ path: 'groupBy', message: __('geçersiz') })
      if (from && to && from > to) r.issues.push({ path: 'to', message: __('başlangıçtan önce olamaz') })
      r.done()
      return { from, to, groupBy: groupBy as OutcomeGroup }
    },
    async handle({ from, to, groupBy }, ctx) {
      const [all, scope, names, users, reasons] = await Promise.all([
        deps.t.quotations.select({ where: { document_date: { from }, status: { in: ['sent', 'won', 'lost', 'expired'] } } }),
        documentScope(ctx, deps.t),
        customerNames(deps),
        deps.refs.users(),
        deps.t.lostReasons.find({}),
      ])
      const day = today(ctx)
      const quotes = all.filter((q) => q.document_date <= to && scope(q))
      const userName = new Map(users.map((u) => [u.id, u.name]))
      const keyOf = (q: QuotationRow) => (groupBy === 'customer' ? q.customer_id : groupBy === 'month' ? q.document_date.slice(0, 7) : (q.sales_rep_user_id ?? '-'))
      const labelOf = (key: string) =>
        groupBy === 'customer' ? (names.get(key)?.name ?? '') : groupBy === 'month' ? key : key === '-' ? __('Temsilci atanmamış') : (userName.get(key) ?? '')
      const rows = [...Map.groupBy(quotes, keyOf)].map(([key, group]) => ({ key, label: labelOf(key), ...counts(group, day) }))
      rows.sort((a, b) => (groupBy === 'month' ? a.key.localeCompare(b.key) : money(b.sentLocal).compare(money(a.sentLocal))))
      const reasonName = new Map(reasons.map((x) => [x.id, x.name]))
      const lost = Map.groupBy(quotes.filter((q) => q.status === 'lost'), (q) => q.lost_reason_id ?? '')
      return {
        rows,
        totals: counts(quotes, day),
        reasons: [...lost]
          .map(([id, group]) => ({ name: reasonName.get(id) ?? __('Neden belirtilmemiş'), count: group.length, totalLocal: sum(group) }))
          .sort((a, b) => b.count - a.count || money(b.totalLocal).compare(money(a.totalLocal))),
      }
    },
  }
  return [report]
}
