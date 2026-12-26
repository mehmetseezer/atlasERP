/**
 * Yeniden değerlemenin kıymetleri (VUK mükerrer 298/Ç, 537 sıra no.lu tebliğ): amortismana tabi, dönem sonunda aktifte
 * kayıtlı ve önceki yıllarda aktife alınmış kıymetler. Arazi ve arsa ile aynı yıl değerlenmiş kıymet girmez.
 */
import { Money } from '@atlas/kernel'
import { CURRENCY, percentOf, periodEnd } from '../domain/depreciation.ts'
import { groupOf } from './asset-class.ts'
import type { RevaluationRow } from './revaluation.ts'
import type { AssetRow, ScheduleTables } from './rows.ts'
import { accumulatedOf, costOf, postedLines } from './schedule.ts'

export interface RevaluationLine {
  readonly asset: AssetRow
  readonly accountGroup: string
  readonly cost: Money
  readonly accumulated: Money
  readonly costIncrease: Money
  readonly accumulatedIncrease: Money
}

export async function revaluationLines(t: ScheduleTables, row: Pick<RevaluationRow, 'period' | 'rate' | 'class_id'>): Promise<RevaluationLine[]> {
  const year = row.period.slice(0, 4)
  const groups = new Map((await t.classes.find({})).map((c) => [c.id, groupOf(c)]))
  const done = new Set((await t.events.select({ where: { type: 'revaluation', happened_on: { from: `${year}-01-01`, before: `${Number(year) + 1}-01-01` } } })).map((e) => e.asset_id))
  const assets = await t.assets.select({ where: { status: { in: ['in_service', 'fully_depreciated'] }, ...(row.class_id ? { class_id: row.class_id } : {}) }, orderBy: [['code', 'asc']] })
  const lines: RevaluationLine[] = []
  for (const asset of assets) {
    if (groups.get(asset.class_id) === 'land' || done.has(asset.id)) continue
    if (asset.acquisition_date.slice(0, 4) >= year || asset.in_service_date! > periodEnd(row.period)) continue
    const cost = costOf(asset)
    const accumulated = accumulatedOf(asset, await postedLines(t.depreciationLines, asset.id))
    const costIncrease = percentOf(cost, row.rate)
    // Net değer eksiye düşmesin: birikmiş amortisman bedele eşitse iki artış da eşittir.
    const accumulatedIncrease = accumulated.equals(cost) ? costIncrease : percentOf(accumulated, row.rate)
    if (costIncrease.isZero()) continue
    lines.push({ asset, accountGroup: groups.get(asset.class_id)!, cost, accumulated, costIncrease, accumulatedIncrease })
  }
  return lines
}
export const total = (lines: readonly RevaluationLine[], key: 'costIncrease' | 'accumulatedIncrease') =>
  lines.reduce((s, l) => s.add(l[key]), Money.zero(CURRENCY))
