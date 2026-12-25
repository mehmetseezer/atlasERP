/**
 * Bakım planları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/plan-panels.ts, görünüm resources/views/plans/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { PlanMachine, PlanBasisOptions, PlanIntervalUnitOptions } from '../contracts/index.ts'
import { toPlan, type PlanRow } from './plan.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { equipmentId: 'equipment_id' } as const
type PanelField = keyof typeof COLUMNS
export interface PlanPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: maintenance.plan.read */
export const FindPlansForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, PlanPanelRow[]>(
  'maintenance.find-plans-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function planPanelQueryHandlers(table: ScopedTable<PlanRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, PlanPanelRow[]> = {
    query: FindPlansForPanel,
    access: { permission: 'maintenance.plan.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(equipmentId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toPlan).map((d) => ({
        id: d.id,
        cells: [d.name, PlanBasisOptions.find((o) => o.value === d.basis)?.label ?? '', String(d.intervalCount ?? ''), PlanIntervalUnitOptions.find((o) => o.value === d.intervalUnit)?.label ?? '', PlanMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
