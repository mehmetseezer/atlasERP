/** Arıza bildirimleri raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunRequestReport, RequestReports } from '../../contracts/index.ts'
import { requestReportQueryHandlers } from '../../application/request-reports.ts'

const handlers = requestReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunRequestReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of RequestReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', from: '01.02.2026' })).toThrow()
})
