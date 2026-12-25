/** Bir iş merkezine bağlı ekipmanlar ve sürmekte olan bakım işleri; üretimdeki panel okur. */
import { ID, defineQuery, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import type { EquipmentStatus } from '../contracts/index.ts'
import { OPEN } from './equipment-status.ts'
import type { MaintenanceTables } from './tables.ts'

export interface WorkcenterEquipmentRow {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly status: EquipmentStatus
  readonly reason: string
  readonly openOrders: number
  /** Açık planlı bakımların en yakın hedefi */
  readonly nextDueOn: string | null
}
/** İzin: maintenance.equipment.read */
export const FindWorkcenterEquipment = defineQuery<{ readonly workcenterId: string }, WorkcenterEquipmentRow[]>('maintenance.find-workcenter-equipment.v1')

export function workcenterPanelQueryHandlers(t: MaintenanceTables) {
  const rows: QueryHandlerRegistration<{ workcenterId: string }, WorkcenterEquipmentRow[]> = {
    query: FindWorkcenterEquipment,
    access: { permission: 'maintenance.equipment.read' },
    validate(input) {
      const r = new InputReader(input)
      const workcenterId = r.text('workcenterId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { workcenterId }
    },
    async handle({ workcenterId }) {
      const linked = (await t.equipmentList.find({ workcenter_id: workcenterId }, { orderBy: [['code', 'asc']] })).filter((e) => e.status !== 'retired')
      return Promise.all(
        linked.map(async (e) => {
          const [orders, plans] = await Promise.all([t.workOrders.find({ equipment_id: e.id }), t.plans.find({ equipment_id: e.id, status: 'active' })])
          const dates = plans.flatMap((p) => p.next_due_on ?? []).sort()
          return { id: e.id, code: e.code, name: e.name, status: e.status as EquipmentStatus, reason: e.down_reason, openOrders: orders.filter((w) => OPEN.includes(w.status)).length, nextDueOn: dates[0] ?? null }
        })
      )
    },
  }
  return [rows]
}
