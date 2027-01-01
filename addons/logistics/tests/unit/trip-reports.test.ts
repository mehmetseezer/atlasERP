/** Seferler raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunTripReport, TripReports } from '../../contracts/index.ts'
import { tripReportQueryHandlers } from '../../application/trip-reports.ts'

const handlers = tripReportQueryHandlers({} as never, {} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunTripReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of TripReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'profit', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'profit', from: '01.02.2026' })).toThrow()
})
