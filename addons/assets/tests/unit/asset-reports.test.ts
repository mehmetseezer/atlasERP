/** Sabit kıymetler raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { RunAssetReport, AssetReports } from '../../contracts/index.ts'
import { assetReportQueryHandlers } from '../../application/asset-reports.ts'

const handlers = assetReportQueryHandlers({} as never)
const validate = (input: unknown) => handlers.find((h) => h.query === RunAssetReport)!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of AssetReports) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: 'list', group: 'yok' })).toThrow()
  expect(() => validate({ report: 'list', from: '01.02.2026' })).toThrow()
})
