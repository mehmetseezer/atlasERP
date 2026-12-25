/** Zaman kayıtları raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunTimesheetReport, TimesheetReports } from '../../contracts/index.ts'
import { timesheetReportQueryHandlers } from '../../application/timesheet-reports.ts'

const handlers = timesheetReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunTimesheetReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of TimesheetReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'time', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'time', from: '01.02.2026' })).toThrow()
})
