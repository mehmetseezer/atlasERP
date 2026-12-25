/** İstihdam dönemleri raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunEmploymentReport, EmploymentReports } from '../../contracts/index.ts'
import { employmentReportQueryHandlers } from '../../application/employment-reports.ts'

const handlers = employmentReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunEmploymentReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of EmploymentReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'turnover', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'turnover', from: '01.02.2026' })).toThrow()
})
