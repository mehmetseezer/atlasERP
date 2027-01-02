/**
 * Nakit akış raporu (Modül Kitapçığı finance, "Raporlar"): kasa ve vadesiz hesap bakiyesinden başlar, açık
 * kalemleri vadesine göre ekler. Dağıtılmamış avanslar, teminattaki çekler, POS, kart ve kredi hesapları girmez.
 */
import { Money, __ } from '@atlas/kernel'
import type { QueryHandlerRegistration } from '@atlas/sdk'
import { GetCashFlow, type CashFlowAmountsDto, type CashFlowDto } from '../contracts/index.ts'
import { FLOW_KINDS, cashFlow, flowPeriods, type FlowItem, type FlowKind } from '../domain/cash-flow.ts'
import { TYPE_INFO } from '../domain/invoice.ts'
import { isSettling } from '../domain/settlement.ts'
import { openSlicesAt } from './aging.ts'
import { cashPosition, localConverter } from './cash-position.ts'
import { openPromises } from './collections.ts'
import { LOCAL_CURRENCY, REPORT_READ, today, type FinanceDeps } from './deps.ts'
import { validator } from './documents.ts'
import { dueDates } from './planned-payments.ts'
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
      const { toLocal, oldRates } = localConverter(deps, now)
      const items: FlowItem[] = []
      const entries = (await deps.t.ledger.find({})).filter((e) => e.date <= now)
      const slices = (await openSlicesAt(deps, entries, now)).filter((s) => !isSettling(s.entry.doc_type))
      const types = await invoiceTypes(deps, slices.map((s) => s.entry))
      const promised = new Map(await openPromises(deps, entries, now))
      const held = new Set((await deps.t.invoices.select({ where: { status: 'posted', hold_reason: { notIn: [''] } } })).map((i) => i.id))
      for (const s of slices) {
        const type = types.get(s.entry.doc_id)
        const receivable = type ? TYPE_INFO[type].role === 'customer' : isDebit(s.entry)
        // Ödemesi durdurulan fatura, yeniden açılana kadar çıkış sayılmaz.
        if (held.has(s.entry.doc_id)) continue
        const local = await toLocal(s.amount, s.local)
        const promise = receivable && s.dueDate < now && !local.isNegative() ? promised.get(s.entry.partner_id) : undefined
        if (!promise) {
          items.push({ kind: receivable ? 'receivables' : 'payables', dueDate: s.dueDate, amount: receivable ? local : local.negate() })
          continue
        }
        const expected = local.compare(promise.amount) <= 0 ? local : promise.amount
        promised.set(s.entry.partner_id, { ...promise, amount: promise.amount.subtract(expected) })
        items.push({ kind: 'receivables', dueDate: promise.date, amount: expected })
        if (!local.subtract(expected).isZero()) items.push({ kind: 'receivables', dueDate: s.dueDate, amount: local.subtract(expected) })
      }
      for (const i of await deps.t.instruments.select({ where: { state: { in: ['portfolio', 'bank_collection', 'issued'] } } }))
        items.push({
          kind: i.direction === 'received' ? 'instruments_in' : 'instruments_out',
          dueDate: i.due_date,
          amount: await toLocal(Money.parse(i.amount, i.currency_code), Money.parse(i.amount_local, LOCAL_CURRENCY)),
        })
      for (const r of await deps.t.paymentRequests.find({ status: 'open' }))
        items.push({ kind: 'requests', dueDate: r.due_date, amount: Money.parse(r.amount, r.currency_code) })

      const periods = flowPeriods(now, unit, COUNT[unit])
      const plans = await deps.t.plannedPayments.find({ is_active: 1 })
      for (const [id, dates] of await dueDates(deps, plans, periods.at(-1)!.to)) {
        const amount = Money.parse(plans.find((p) => p.id === id)!.amount, LOCAL_CURRENCY)
        for (const dueDate of dates) items.push({ kind: 'planned', dueDate, amount })
      }
      const position = await cashPosition(deps, ctx, now, toLocal)
      const visible = position !== null
      const opening = position ?? Money.zero(LOCAL_CURRENCY)
      const flow = cashFlow(opening, periods, items, withOverdue)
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
