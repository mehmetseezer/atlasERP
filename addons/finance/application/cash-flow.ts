/**
 * Nakit akış raporu (Modül Kitapçığı finance, "Raporlar"): kasa ve vadesiz hesap bakiyesinden başlar, açık
 * kalemleri vadesine göre ekler. Dağıtılmamış avanslar, teminattaki çekler, POS, kart ve kredi hesapları girmez.
 */
import { Money, convertMoney, __ } from '@atlas/kernel'
import type { QueryHandlerRegistration } from '@atlas/sdk'
import { GetCashFlow, type CashFlowAmountsDto, type CashFlowDto } from '../contracts/index.ts'
import { FLOW_KINDS, cashFlow, flowPeriods, type FlowItem, type FlowKind } from '../domain/cash-flow.ts'
import { TYPE_INFO } from '../domain/invoice.ts'
import { isSettling } from '../domain/settlement.ts'
import { sumMoves } from './accounts.ts'
import { openSlicesAt } from './aging.ts'
import { LOCAL_CURRENCY, REPORT_READ, allowed, today, type FinanceDeps } from './deps.ts'
import { validator } from './documents.ts'
import { invoiceTypes, isDebit } from './settlement.ts'

const COUNT = { week: 13, month: 6 } as const
const texts = (amounts: Readonly<Record<FlowKind, Money>>) =>
  Object.fromEntries(FLOW_KINDS.map((k) => [k, amounts[k].toDecimalString()])) as unknown as CashFlowAmountsDto

export function cashFlowQueryHandlers(deps: FinanceDeps) {
  const report: QueryHandlerRegistration<{ unit?: 'week' | 'month'; withOverdue?: boolean }, CashFlowDto> = {
    query: GetCashFlow,
    access: REPORT_READ,
    validate: validator((r) => {
      const unit = r.text('unit') || 'week'
      if (unit !== 'week' && unit !== 'month') r.issues.push({ path: 'unit', message: __('week ya da month') })
      return { unit: unit as 'week' | 'month', withOverdue: r.bool('withOverdue') ?? true }
    }),
    async handle({ unit = 'week', withOverdue = true }, ctx) {
      const now = today(ctx)
      const rates = new Map<string, string | undefined>()
      const oldRates = new Set<string>()
      /** Tahmin bugünün kuruyladır; kur yoksa belgenin yerel tutarı kullanılır. */
      const toLocal = async (amount: Money, documentLocal: Money): Promise<Money> => {
        if (amount.currency === LOCAL_CURRENCY) return amount
        if (!rates.has(amount.currency)) rates.set(amount.currency, await deps.refs.rate(amount.currency, now))
        const rate = rates.get(amount.currency)
        if (rate) return convertMoney(amount, rate, LOCAL_CURRENCY)
        oldRates.add(amount.currency)
        return documentLocal
      }

      const items: FlowItem[] = []
      const entries = (await deps.t.ledger.find({})).filter((e) => e.date <= now)
      const slices = (await openSlicesAt(deps, entries, now)).filter((s) => !isSettling(s.entry.doc_type))
      const types = await invoiceTypes(deps, slices.map((s) => s.entry))
      for (const s of slices) {
        const type = types.get(s.entry.doc_id)
        const receivable = type ? TYPE_INFO[type].role === 'customer' : isDebit(s.entry)
        const local = await toLocal(s.amount, s.local)
        items.push({ kind: receivable ? 'receivables' : 'payables', dueDate: s.dueDate, amount: receivable ? local : local.negate() })
      }
      for (const i of await deps.t.instruments.select({ where: { state: { in: ['portfolio', 'bank_collection', 'issued'] } } }))
        items.push({
          kind: i.direction === 'received' ? 'instruments_in' : 'instruments_out',
          dueDate: i.due_date,
          amount: await toLocal(Money.parse(i.amount, i.currency_code), Money.parse(i.amount_local, LOCAL_CURRENCY)),
        })
      for (const r of await deps.t.paymentRequests.find({ status: 'open' }))
        items.push({ kind: 'requests', dueDate: r.due_date, amount: Money.parse(r.amount, r.currency_code) })

      const visible = (await Promise.all(['finance.cash.read-all', 'finance.bank-balance.read'].map((p) => allowed(ctx, p)))).every(Boolean)
      let opening = Money.zero(LOCAL_CURRENCY)
      if (visible) {
        const accounts = new Set([...(await deps.t.cashboxes.find({})), ...(await deps.t.bankAccounts.find({ type: 'current' }))].map((a) => a.id))
        const byCurrency = new Map<string, Awaited<ReturnType<typeof deps.t.moneyMoves.find>>>()
        for (const m of await deps.t.moneyMoves.find({}))
          if (m.date <= now && accounts.has(m.account_id)) byCurrency.set(m.currency_code, [...(byCurrency.get(m.currency_code) ?? []), m])
        for (const [currency, moves] of byCurrency) {
          const local = moves.reduce((s, m) => {
            const value = Money.parse(m.amount_local, LOCAL_CURRENCY)
            return Number(m.amount_in) ? s.add(value) : s.subtract(value)
          }, Money.zero(LOCAL_CURRENCY))
          opening = opening.add(await toLocal(sumMoves(moves, currency), local))
        }
      }
      const flow = cashFlow(opening, flowPeriods(now, unit, COUNT[unit]), items, withOverdue)
      return {
        unit,
        withOverdue,
        opening: visible ? opening.toDecimalString() : null,
        periods: flow.periods.map((p) => ({
          from: p.from,
          to: p.to,
          amounts: texts(p.amounts),
          net: p.net.toDecimalString(),
          closing: visible ? p.closing.toDecimalString() : null,
        })),
        overdue: texts(flow.overdue),
        later: texts(flow.later),
        oldRates: [...oldRates].sort(),
      }
    },
  }
  return [report]
}
