/** Taşıma işleri raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunOrderReport, OrderReports } from '../../contracts/index.ts'
import { orderReportQueryHandlers } from '../../application/order-reports.ts'

const handlers = orderReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunOrderReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of OrderReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'customers', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'customers', from: '01.02.2026' })).toThrow()
})
