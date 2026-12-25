/** Servisler raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunServiceReport, ServiceReports } from '../../contracts/index.ts'
import { serviceReportQueryHandlers } from '../../application/service-reports.ts'

const handlers = serviceReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunServiceReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of ServiceReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', from: '01.02.2026' })).toThrow()
})
