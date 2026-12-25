/** İzin talepleri raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunLeaveRequestReport, LeaveRequestReports } from '../../contracts/index.ts'
import { leaveRequestReportQueryHandlers } from '../../application/leave-request-reports.ts'

const handlers = leaveRequestReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunLeaveRequestReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of LeaveRequestReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'usage', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'usage', from: '01.02.2026' })).toThrow()
})
