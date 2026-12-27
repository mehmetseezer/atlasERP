/** Masraf merkezi raporu: gider hesaplarının aralıktaki net borcu, merkez ağacında (Modül Kitapçığı accounting, "Raporlar"). */
import { NotFoundError, type Money, __ } from '@atlas/kernel'
import { ID, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetCostCenterReport,
  type CostCenterReportDto,
  type CostCenterReportRowDto,
  type ReportRangeInput,
} from '../contracts/index.ts'
import { ZERO, mainCodeOf } from '../domain/ledger.ts'
import { CLOSING_STEPS } from '../domain/year-end.ts'
import { accountMap, isYearEnd, openingMissing, readLines, resolveRange } from './book.ts'
import { validator, type AccountingDeps } from './deps.ts'
import { readRange } from './reports.ts'
import type { AccountRow, CostCenterRow } from './rows.ts'

/** Yansıtma ve fark hesapları aynı gideri ikinci kez gösterir; yalnızca giderin ilk yazıldığı hesaplar okunur. */
const isCost = (a: AccountRow) =>
  a.level >= 3 && (/^7[1-8]0$|^79[0-7]$/.test(mainCodeOf(a.code)) || (a.type === 'expense' && a.code.startsWith('6')))

export function costCenterReportHandlers(deps: AccountingDeps) {
  const report: QueryHandlerRegistration<ReportRangeInput & { costCenterId?: string }, CostCenterReportDto> = {
    query: GetCostCenterReport,
    access: { permission: 'accounting.report.read' },
    validate: validator((r) => {
      const costCenterId = r.text('costCenterId', { pattern: ID, patternMessage: __('masraf merkezi bulunamadı') })
      return { ...readRange(r), ...(costCenterId ? { costCenterId } : {}) }
    }),
    async handle(input, ctx) {
      const range = await resolveRange(deps, ctx, input)
      const accounts = await accountMap(deps)
      const centers = await deps.t.costCenters.find({}, { orderBy: [['code', 'asc']] })
      if (input.costCenterId && !centers.some((c) => c.id === input.costCenterId)) throw new NotFoundError(__('Masraf merkezi bulunamadı.'))
      const sums = new Map<string, Map<string, Money>>()
      for (const l of await readLines(deps, range, accounts)) {
        if (l.before || !isCost(l.account) || isYearEnd(l, CLOSING_STEPS)) continue
        const key = l.row.cost_center_id ?? ''
        const byAccount = sums.get(key) ?? new Map<string, Money>()
        byAccount.set(l.account.code, (byAccount.get(l.account.code) ?? ZERO).add(l.debit).subtract(l.credit))
        sums.set(key, byAccount)
      }
      const names = new Map([...accounts.values()].map((a) => [a.code, a.name]))
      const ownOf = (id: string) => [...(sums.get(id)?.values() ?? [])].reduce((s, m) => s.add(m), ZERO)
      const accountsOf = (id: string) =>
        [...(sums.get(id) ?? [])]
          .filter(([, m]) => !m.isZero())
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([code, m]) => ({ code, name: names.get(code) ?? '', amount: m.toDecimalString() }))
      const rows: CostCenterReportRowDto[] = []
      const visit = (c: CostCenterRow, depth: number): Money => {
        const at = rows.length
        let total = ownOf(c.id)
        for (const child of centers.filter((x) => x.parent_id === c.id)) total = total.add(visit(child, depth + 1))
        // Hareketi olmayan dal listelenmez.
        if (rows.length > at || accountsOf(c.id).length)
          rows.splice(at, 0, {
            costCenterId: c.id,
            code: c.code,
            name: c.name,
            type: c.type,
            depth,
            own: ownOf(c.id).toDecimalString(),
            total: total.toDecimalString(),
            accounts: accountsOf(c.id),
          })
        return total
      }
      let total = ZERO
      for (const c of centers.filter((x) => (input.costCenterId ? x.id === input.costCenterId : !x.parent_id))) total = total.add(visit(c, 0))
      if (!input.costCenterId && accountsOf('').length) {
        const own = ownOf('')
        total = total.add(own)
        const text = own.toDecimalString()
        rows.push({ costCenterId: null, code: '', name: __('Masraf merkezi yazılmamış'), type: '', depth: 0, own: text, total: text, accounts: accountsOf('') })
      }
      return { from: range.from, to: range.to, openingMissing: await openingMissing(deps, range.year), rows, total: total.toDecimalString() }
    },
  }
  return { queries: [report] }
}
