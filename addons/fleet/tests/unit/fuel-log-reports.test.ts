/** Yakıt kayıtları raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunFuelLogReport, FuelLogReports } from '../../contracts/index.ts'
import { fuelLogReportQueryHandlers } from '../../application/fuel-log-reports.ts'

const handlers = fuelLogReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunFuelLogReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of FuelLogReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'summary', from: '01.02.2026' })).toThrow()
})
