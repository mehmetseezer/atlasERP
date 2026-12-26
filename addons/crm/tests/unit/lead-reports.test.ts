/** Adaylar raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunLeadReport, LeadReports } from '../../contracts/index.ts'
import { leadReportQueryHandlers } from '../../application/lead-reports.ts'

const handlers = leadReportQueryHandlers({} as never, {} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunLeadReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of LeadReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'sources', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'sources', from: '01.02.2026' })).toThrow()
})
