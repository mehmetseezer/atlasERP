/** Aktiviteler raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunActivityReport, ActivityReports } from '../../contracts/index.ts'
import { activityReportQueryHandlers } from '../../application/activity-reports.ts'

const handlers = activityReportQueryHandlers({} as never, {} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunActivityReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of ActivityReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', from: '01.02.2026' })).toThrow()
})
