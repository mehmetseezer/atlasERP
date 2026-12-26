/** Masraf talepleri raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunExpenseReport, ExpenseReports } from '../../contracts/index.ts'
import { expenseReportQueryHandlers } from '../../application/expense-reports.ts'

const handlers = expenseReportQueryHandlers({} as never, {} as never, {} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunExpenseReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of ExpenseReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', from: '01.02.2026' })).toThrow()
})
