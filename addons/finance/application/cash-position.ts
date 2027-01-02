/** Eldeki para: kasa ve vadesiz hesapların TL karşılığı; nakit akış, ödenecekler ve çalışma alanı aynı hesabı kullanır. */
import { Money, convertMoney } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { sumMoves } from './accounts.ts'
import { LOCAL_CURRENCY, allowed, type FinanceDeps } from './deps.ts'
import type { MoneyMoveRow } from './rows.ts'

/** Bugünün kuruyla TL karşılığı; kur yoksa belgenin yerel tutarı kullanılır ve para birimi `oldRates`'e yazılır. */
export function localConverter(deps: FinanceDeps, date: string) {
  const rates = new Map<string, string | undefined>()
  const oldRates = new Set<string>()
  const toLocal = async (amount: Money, documentLocal: Money): Promise<Money> => {
    if (amount.currency === LOCAL_CURRENCY) return amount
    if (!rates.has(amount.currency)) rates.set(amount.currency, await deps.refs.rate(amount.currency, date))
    const rate = rates.get(amount.currency)
    if (rate) return convertMoney(amount, rate, LOCAL_CURRENCY)
    oldRates.add(amount.currency)
    return documentLocal
  }
  return { toLocal, oldRates }
}

/** Bütün kasa ve banka bakiyelerini görme izni yoksa null. */
export async function cashPosition(
  deps: FinanceDeps,
  ctx: Pick<HandlerContext, 'principal' | 'can'>,
  date: string,
  toLocal: (amount: Money, documentLocal: Money) => Promise<Money>
): Promise<Money | null> {
  if (!(await Promise.all(['finance.cash.read-all', 'finance.bank-balance.read'].map((p) => allowed(ctx, p)))).every(Boolean)) return null
  const accounts = new Set([...(await deps.t.cashboxes.find({})), ...(await deps.t.bankAccounts.find({ type: 'current' }))].map((a) => a.id))
  const byCurrency = new Map<string, MoneyMoveRow[]>()
  for (const m of await deps.t.moneyMoves.find({}))
    if (m.date <= date && accounts.has(m.account_id)) byCurrency.set(m.currency_code, [...(byCurrency.get(m.currency_code) ?? []), m])
  let total = Money.zero(LOCAL_CURRENCY)
  for (const [currency, moves] of byCurrency) {
    const local = moves.reduce((s, m) => {
      const value = Money.parse(m.amount_local, LOCAL_CURRENCY)
      return Number(m.amount_in) ? s.add(value) : s.subtract(value)
    }, Money.zero(LOCAL_CURRENCY))
    total = total.add(await toLocal(sumMoves(moves, currency), local))
  }
  return total
}
