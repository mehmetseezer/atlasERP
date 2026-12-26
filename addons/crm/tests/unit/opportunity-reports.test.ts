/** Fırsatlar raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunOpportunityReport, OpportunityReports } from '../../contracts/index.ts'
import { opportunityReportQueryHandlers } from '../../application/opportunity-reports.ts'

const handlers = opportunityReportQueryHandlers({} as never, {} as never, {} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunOpportunityReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of OpportunityReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'pipeline', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'pipeline', from: '01.02.2026' })).toThrow()
})
