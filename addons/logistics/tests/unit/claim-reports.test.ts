/** Hasar ve eksik mal raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunClaimReport, ClaimReports } from '../../contracts/index.ts'
import { claimReportQueryHandlers } from '../../application/claim-reports.ts'

const handlers = claimReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunClaimReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of ClaimReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'losses', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'losses', from: '01.02.2026' })).toThrow()
})
