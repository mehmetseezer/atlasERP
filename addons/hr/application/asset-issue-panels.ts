/**
 * Zimmetler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/asset-issue-panels.ts, görünüm resources/views/asset-issues/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { AssetIssueMachine, AssetIssueCategoryOptions } from '../contracts/index.ts'
import { toAssetIssue, visibleAssetIssue, type AssetIssueRow } from './asset-issue.ts'
import type { PeopleTables } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { employeeId: 'employee_id' } as const
type PanelField = keyof typeof COLUMNS
export interface AssetIssuePanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: hr.asset-issue.read */
export const FindAssetIssuesForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, AssetIssuePanelRow[]>(
  'hr.find-asset-issues-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function assetIssuePanelQueryHandlers(people: PeopleTables, table: ScopedTable<AssetIssueRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, AssetIssuePanelRow[]> = {
    query: FindAssetIssuesForPanel,
    access: { permission: 'hr.asset-issue.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(employeeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleAssetIssue(ctx, people))).slice(0, LIMIT)
      return (found).map(toAssetIssue).map((d) => ({
        id: d.id,
        cells: [d.number, d.item, AssetIssueCategoryOptions.find((o) => o.value === d.category)?.label ?? '', d.assetRef, AssetIssueMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
