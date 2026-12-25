/**
 * Olay tüketicileri (kural 4 ve 5): bakımın kendi ekipman olayları iş merkezini günceller, üretimin arıza olayı bakım iş
 * emri açar. Üretim kurulu değilse olay gelmez, eşleme de boş döner.
 */
import type { SubscriberRegistry } from '@atlas/sdk'
import { parseWorkcenterDownV1, WorkcenterDownV1 } from '@atlas/addon-manufacturing/contracts'
import { EquipmentDownV1, EquipmentUpV1, parseEquipmentDownV1, parseEquipmentUpV1 } from '../../contracts/index.ts'
import { ReportWorkcenterDown, SyncWorkcenter } from '../../application/workcenter-sync.ts'

export function registerWorkcenterEvents(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'maintenance.workcenter-equipment-down',
    event: EquipmentDownV1,
    async handle({ payload }, ctx) {
      await ctx.commands.dispatch(SyncWorkcenter, { equipmentId: parseEquipmentDownV1(payload).equipmentId })
    },
  })
  subscribe.register({
    name: 'maintenance.workcenter-equipment-up',
    event: EquipmentUpV1,
    async handle({ payload }, ctx) {
      await ctx.commands.dispatch(SyncWorkcenter, { equipmentId: parseEquipmentUpV1(payload).equipmentId })
    },
  })
  subscribe.register({
    name: 'maintenance.workcenter-down',
    event: WorkcenterDownV1,
    async handle({ payload }, ctx) {
      const e = parseWorkcenterDownV1(payload)
      await ctx.commands.dispatch(ReportWorkcenterDown, { workcenterId: e.workcenterId, code: e.code, reason: e.downReason ?? '' })
    },
  })
}
