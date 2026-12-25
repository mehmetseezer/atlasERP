/** Personeller raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunEmployeeReport, EmployeeReports } from '../../contracts/index.ts'
import { employeeReportQueryHandlers } from '../../application/employee-reports.ts'

const handlers = employeeReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunEmployeeReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of EmployeeReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'headcount', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'headcount', from: '01.02.2026' })).toThrow()
})
