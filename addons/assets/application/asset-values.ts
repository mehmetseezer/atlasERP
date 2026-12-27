/** Kartın bugünkü değeri ve olayları; yeniden değerlemenin satırları (Modül Kitapçığı assets, iş kuralı 5). */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetAssetValues, GetRevaluationLines, type AssetEventType, type AssetValuesDto, type RevaluationLineDto } from '../contracts/index.ts'
import type { RevaluationRow } from './value-rows.ts'
import { revaluationLines } from './revaluation-lines.ts'
import type { ScheduleTables } from './rows.ts'
import { accumulatedOf, costOf, postedLines } from './schedule.ts'

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function assetValueQueryHandlers(t: ScheduleTables & { readonly revaluations: ScopedTable<RevaluationRow> }) {
  const values: QueryHandlerRegistration<{ id: string }, AssetValuesDto> = {
    query: GetAssetValues,
    access: { permission: 'assets.asset.read' },
    validate: readId,
    async handle({ id }) {
      const asset = await t.assets.findOne({ id })
      if (!asset) throw new NotFoundError(__('Sabit kıymet bulunamadı.'))
      const cost = costOf(asset)
      const accumulated = accumulatedOf(asset, await postedLines(t.depreciationLines, id))
      const events = await t.events.find({ asset_id: id }, { orderBy: [['happened_on', 'desc'], ['created_at', 'desc']] })
      return {
        cost: cost.toDecimalString(),
        accumulated: accumulated.toDecimalString(),
        bookValue: cost.subtract(accumulated).toDecimalString(),
        events: events.map((e) => ({
          id: e.id,
          type: e.type as AssetEventType,
          date: e.happened_on,
          sourceId: e.source_id,
          sourceNo: e.source_no,
          costDelta: e.cost_delta,
          accumulatedDelta: e.accumulated_delta,
          rate: e.rate,
          fromLocationId: e.from_location_id,
          toLocationId: e.to_location_id,
          fromCustodianId: e.from_custodian_id,
          toCustodianId: e.to_custodian_id,
          fromCostCenter: e.from_cost_center,
          toCostCenter: e.to_cost_center,
          note: e.note,
        })),
      }
    },
  }
  const lines: QueryHandlerRegistration<{ id: string }, RevaluationLineDto[]> = {
    query: GetRevaluationLines,
    access: { permission: 'assets.revaluation.read' },
    validate: readId,
    async handle({ id }) {
      const row = await t.revaluations.findOne({ id })
      if (!row) throw new NotFoundError(__('Yeniden değerleme bulunamadı.'))
      if (row.status === 'draft')
        return (await revaluationLines(t, row)).map((l) => ({
          assetId: l.asset.id,
          code: l.asset.code,
          name: l.asset.name,
          cost: l.cost.toDecimalString(),
          accumulated: l.accumulated.toDecimalString(),
          costIncrease: l.costIncrease.toDecimalString(),
          accumulatedIncrease: l.accumulatedIncrease.toDecimalString(),
        }))
      const assets = new Map((await t.assets.find({})).map((a) => [a.id, a]))
      const lines = (await t.events.find({ source_id: id })).map((e) => {
        const asset = assets.get(e.asset_id)!
        return {
          assetId: asset.id,
          code: asset.code,
          name: asset.name,
          cost: e.cost_before!,
          accumulated: e.accumulated_before!,
          costIncrease: e.cost_delta!,
          accumulatedIncrease: e.accumulated_delta!,
        }
      })
      return lines.sort((a, b) => a.code.localeCompare(b.code, 'tr'))
    },
  }
  return [values, lines]
}
