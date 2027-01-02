/** Ay kapanışının finanstan okudukları (ADR-0082). Hepsi okunurken bulunur; saklanan durum yoktur. */
import { Money, __ } from '@atlas/kernel'
import type { InputReader, QueryHandlerRegistration } from '@atlas/sdk'
import { GetControlBalances, GetMonthEndStatus, type ControlBalanceDto, type ControlBalancesDto, type MonthEndStatusDto, type OpenDocumentKindDto } from '../contracts/index.ts'
import { isPurchase } from '../domain/invoice.ts'
import { LOCAL_CURRENCY, REPORT_READ, allowed, type FinanceDeps } from './deps.ts'
import { readDate, validator } from './documents.ts'
import { addDays } from './format.ts'
import { missingRevaluations } from './fx-revaluation.ts'
import { partnerNames } from './invoices.ts'

const required = (r: InputReader, key: string) => {
  const date = readDate(r, key)
  if (!date) r.issues.push({ path: key, message: __('zorunlu') })
  return date ?? ''
}

export function monthEndHandlers(deps: FinanceDeps) {
  const status: QueryHandlerRegistration<{ from: string; to: string }, MonthEndStatusDto> = {
    query: GetMonthEndStatus,
    access: REPORT_READ,
    validate: validator((r) => ({ from: required(r, 'from'), to: required(r, 'to') })),
    async handle({ from, to }) {
      const within = { from, before: addDays(to, 1) }
      const [invoices, payments, cash, slips, revaluations] = await Promise.all([
        deps.t.invoices.select({ where: { status: { in: ['draft', 'pending_approval'] }, invoice_date: within } }),
        deps.t.payments.select({ where: { status: 'draft', date: within } }),
        deps.t.cashEntries.total({ where: { status: 'draft', date: within } }),
        deps.t.instrumentSlips.total({ where: { status: 'draft', date: within } }),
        missingRevaluations(deps, to),
      ])
      const bills = invoices.filter((i) => isPurchase(i.type)).length
      const receipts = payments.filter((p) => p.direction === 'in').length
      const counts: ReadonlyArray<readonly [OpenDocumentKindDto, number]> = [
        ['invoice', invoices.length - bills],
        ['bill', bills],
        ['receipt', receipts],
        ['payment', payments.length - receipts],
        ['cash_entry', cash],
        ['instrument_slip', slips],
      ]
      return { open: counts.filter(([, count]) => count).map(([kind, count]) => ({ kind, count })), revaluations }
    },
  }

  const balances: QueryHandlerRegistration<{ date: string }, ControlBalancesDto> = {
    query: GetControlBalances,
    access: REPORT_READ,
    validate: validator((r) => ({ date: required(r, 'date') })),
    async handle({ date }, ctx) {
      const until = { before: addDays(date, 1) }
      const moneyHidden = !(await Promise.all(['finance.cash.read-all', 'finance.bank-balance.read'].map((p) => allowed(ctx, p)))).every(Boolean)
      const sums = new Map<string, Money>()
      const add = (kind: ControlBalanceDto['kind'], id: string, amount: Money) => {
        const key = `${kind}|${id}`
        sums.set(key, (sums.get(key) ?? Money.zero(LOCAL_CURRENCY)).add(amount))
      }
      const tl = (text: string) => Money.parse(text, LOCAL_CURRENCY)
      for (const e of await deps.t.ledger.select({ where: { date: until } })) add('partner', e.partner_id, tl(e.debit).subtract(tl(e.credit)))
      if (!moneyHidden)
        for (const m of await deps.t.moneyMoves.select({ where: { date: until } })) add(m.account_type, m.account_id, Number(m.amount_in) ? tl(m.amount_local) : tl(m.amount_local).negate())
      // Cari farkı ertesi gün geri alınır, yalnızca değerleme gününde bakiyededir; kasa ve banka farkı kalıcıdır.
      for (const r of await deps.t.fxRevaluations.select({ where: { status: 'posted', date: until } }))
        for (const l of await deps.t.fxRevaluationLines.find({ revaluation_id: r.id })) {
          if (l.kind === 'cashbox' || l.kind === 'bank') {
            if (!moneyHidden) add(l.kind, l.ref_id, tl(l.difference))
          } else if (r.date === date) add('partner', l.ref_id, tl(l.difference))
        }
      const [partners, boxes, banks] = await Promise.all([partnerNames(deps), deps.t.cashboxes.find({}), deps.t.bankAccounts.find({})])
      const names = new Map<string, { code: string; name: string }>([...partners, ...[...boxes, ...banks].map((a) => [a.id, { code: a.code, name: a.name }] as const)])
      const rows = [...sums]
        .filter(([, balance]) => !balance.isZero())
        .map(([key, balance]): ControlBalanceDto => {
          const [kind, id] = key.split('|') as [ControlBalanceDto['kind'], string]
          return { kind, id, code: names.get(id)?.code ?? '', name: names.get(id)?.name ?? '', balance: balance.toDecimalString() }
        })
      return { date, rows, moneyHidden }
    },
  }
  return [status, balances]
}
