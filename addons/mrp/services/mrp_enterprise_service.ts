import { DateTime } from 'luxon'
import ManufacturingOrder from '../models/manufacturing_order.ts'
import ManufacturingOrderOperation from '../models/manufacturing_order_operation.ts'
import MrpWorkcenter from '../models/mrp_workcenter.ts'
import MrpSetting from '../models/mrp_setting.ts'
import MrpDowntimeLog, { type DowntimeCategory } from '../models/mrp_downtime_log.ts'
import stockService from '../../stock/services/stock_service.ts'
import { DEFAULT_MRP_CONFIG } from '../constants.ts'
import {
  MrpAnalyticsEngine,
  type ShortageInputLine,
  type CapacityWorkcenterInput,
  type OeeWorkcenterInput,
  type OrderCostInput,
} from '../domain/mrp_analytics_engine.ts'

export class MrpEnterpriseService {
  /**
   * Gets or creates persistent MRP settings for a company.
   */
  async getOrCreateSettings(companyId: number): Promise<MrpSetting> {
    const cid = companyId || 1
    let setting = await MrpSetting.query().where('company_id', cid).first()
    if (!setting) {
      setting = await MrpSetting.create({
        companyId: cid,
        orderPrefix: DEFAULT_MRP_CONFIG.orderPrefix,
        bomPrefix: DEFAULT_MRP_CONFIG.bomPrefix,
        autoConsume: DEFAULT_MRP_CONFIG.autoConsume,
        autoReserveMaterials: true,
        enforceQualityGate: false,
        allowNegativeConsumption: false,
        standardOeeTarget: DEFAULT_MRP_CONFIG.standardOeeTarget,
        shiftHours: 8,
        shiftsPerDay: 2,
        planningHorizonDays: 14,
        defaultScrapAllowancePct: 2,
      })
    }
    return setting
  }

  /**
   * Updates persistent MRP settings for a company.
   */
  async updateSettings(
    companyId: number,
    payload: {
      orderPrefix?: string
      bomPrefix?: string
      autoConsume?: boolean
      autoReserveMaterials?: boolean
      enforceQualityGate?: boolean
      allowNegativeConsumption?: boolean
      standardOeeTarget?: number
      shiftHours?: number
      shiftsPerDay?: number
      planningHorizonDays?: number
      defaultScrapAllowancePct?: number
    }
  ): Promise<MrpSetting> {
    const setting = await this.getOrCreateSettings(companyId)
    if (payload.orderPrefix !== undefined) {
      setting.orderPrefix = payload.orderPrefix.trim() || DEFAULT_MRP_CONFIG.orderPrefix
    }
    if (payload.bomPrefix !== undefined) {
      setting.bomPrefix = payload.bomPrefix.trim() || DEFAULT_MRP_CONFIG.bomPrefix
    }
    if (payload.autoConsume !== undefined) setting.autoConsume = payload.autoConsume
    if (payload.autoReserveMaterials !== undefined) {
      setting.autoReserveMaterials = payload.autoReserveMaterials
    }
    if (payload.enforceQualityGate !== undefined) {
      setting.enforceQualityGate = payload.enforceQualityGate
    }
    if (payload.allowNegativeConsumption !== undefined) {
      setting.allowNegativeConsumption = payload.allowNegativeConsumption
    }
    if (payload.standardOeeTarget !== undefined) {
      setting.standardOeeTarget = Math.max(
        10,
        Math.min(100, Number(payload.standardOeeTarget) || 85)
      )
    }
    if (payload.shiftHours !== undefined) {
      setting.shiftHours = Math.max(1, Math.min(24, Number(payload.shiftHours) || 8))
    }
    if (payload.shiftsPerDay !== undefined) {
      setting.shiftsPerDay = Math.max(1, Math.min(4, Math.round(Number(payload.shiftsPerDay) || 2)))
    }
    if (payload.planningHorizonDays !== undefined) {
      setting.planningHorizonDays = Math.max(
        1,
        Math.min(180, Math.round(Number(payload.planningHorizonDays) || 14))
      )
    }
    if (payload.defaultScrapAllowancePct !== undefined) {
      setting.defaultScrapAllowancePct = Math.max(
        0,
        Math.min(50, Number(payload.defaultScrapAllowancePct) || 0)
      )
    }

    await setting.save()
    return setting
  }

  /**
   * Shop Floor Control (MES) workspace: active and queued work center operations.
   */
  async getShopFloorWorkspace(filters: { workcenterId?: number | null; status?: string }) {
    const workcenters = await MrpWorkcenter.query().where('is_active', true).orderBy('name', 'asc')

    const query = ManufacturingOrderOperation.query()
      .preload('order', (moQ) => moQ.preload('product'))
      .preload('workcenter')
      .whereHas('order', (moQ) => {
        moQ.whereNotIn('status', ['cancelled'])
      })
      .orderBy('status', 'asc')
      .orderBy('sequence', 'asc')
      .orderBy('id', 'desc')

    if (filters.workcenterId) {
      query.where('workcenter_id', filters.workcenterId)
    }

    const allOps = await query

    const counts = {
      all: allOps.length,
      pending: allOps.filter((o) => o.status === 'pending').length,
      in_progress: allOps.filter((o) => o.status === 'in_progress').length,
      blocked: allOps.filter((o) => o.status === 'blocked').length,
      done: allOps.filter((o) => o.status === 'done').length,
    }

    const activeStatus = filters.status && filters.status !== 'all' ? filters.status : 'all'
    const operations =
      activeStatus === 'all' ? allOps : allOps.filter((o) => o.status === activeStatus)

    return {
      workcenters,
      operations,
      counts,
      activeStatus,
      selectedWorkcenterId: filters.workcenterId || null,
    }
  }

  /**
   * Transitions a shop floor operation state (start, pause, block, complete)
   * and keeps parent Manufacturing Order state synchronized.
   */
  async transitionOperation(
    operationId: number,
    action: 'start' | 'pause' | 'block' | 'complete',
    actualDurationMinutes?: number | null
  ) {
    const op = await ManufacturingOrderOperation.query()
      .where('id', operationId)
      .preload('order')
      .firstOrFail()

    if (action === 'start') {
      op.status = 'in_progress'
      if (op.order && (op.order.status === 'confirmed' || op.order.status === 'draft')) {
        op.order.status = 'in_progress'
        await op.order.save()
      }
    } else if (action === 'pause') {
      op.status = 'pending'
      if (actualDurationMinutes && actualDurationMinutes > 0) {
        op.actualDuration = Number(op.actualDuration || 0) + Number(actualDurationMinutes)
      }
    } else if (action === 'block') {
      op.status = 'blocked'
    } else if (action === 'complete') {
      op.status = 'done'
      if (actualDurationMinutes && actualDurationMinutes > 0) {
        op.actualDuration = Number(actualDurationMinutes)
      } else if (!op.actualDuration || Number(op.actualDuration) <= 0) {
        op.actualDuration = Number(op.plannedDuration || 0)
      }
    }

    await op.save()
    return op
  }

  /**
   * Material Requirements Planning (MRP) & Finite Capacity Planning workspace.
   */
  async getPlanningWorkspace(companyId: number) {
    const settings = await this.getOrCreateSettings(companyId)

    const openOrders = await ManufacturingOrder.query()
      .whereIn('status', ['draft', 'waiting_materials', 'confirmed', 'in_progress'])
      .preload('product')
      .preload('lines', (lineQ) => lineQ.preload('product'))
      .preload('operations')
      .orderBy('order_date', 'asc')

    const stockOnHandMap = await stockService.getStockOnHandMap()

    const shortageLines: ShortageInputLine[] = []
    for (const mo of openOrders) {
      for (const line of mo.lines) {
        shortageLines.push({
          productId: line.productId,
          productName: line.product?.name || line.productName,
          sku: line.product?.internalRef || `#${line.productId}`,
          unitCost: Number(line.product?.cost || 0),
          plannedQty: Number(line.plannedQty || 0),
          consumedQty: Number(line.consumedQty || 0),
          moRef: mo.ref,
        })
      }
    }

    const shortages = MrpAnalyticsEngine.computeBomNetShortages(shortageLines, stockOnHandMap)

    const workcenters = await MrpWorkcenter.query()
      .where('is_active', true)
      .preload('moOperations', (opQ) => {
        opQ.whereIn('status', ['pending', 'in_progress', 'blocked'])
      })
      .orderBy('name', 'asc')

    const capacityInputs: CapacityWorkcenterInput[] = workcenters.map((wc) => {
      const openOps = wc.moOperations || []
      const scheduledMinutes = openOps.reduce(
        (sum, op) => sum + Math.max(0, Number(op.plannedDuration || 0)),
        0
      )
      return {
        id: wc.id,
        code: wc.code,
        name: wc.name,
        capacity: Number(wc.capacity || 1),
        timeEfficiency: Number(wc.timeEfficiency || 100),
        costPerHour: Number(wc.costPerHour || 0),
        scheduledMinutes,
        activeOperationCount: openOps.filter((o) => o.status === 'in_progress').length,
        pendingOperationCount: openOps.filter((o) => o.status === 'pending').length,
      }
    })

    const capacity = MrpAnalyticsEngine.computeWorkcenterCapacity(
      capacityInputs,
      Number(settings.shiftHours || 8),
      Number(settings.shiftsPerDay || 2),
      Number(settings.planningHorizonDays || 14)
    )

    return {
      settings,
      openOrderCount: openOrders.length,
      shortages,
      capacity,
    }
  }

  /**
   * OEE, Downtime & MO Cost Variance Analytics workspace.
   */
  async getAnalyticsWorkspace(companyId: number) {
    const settings = await this.getOrCreateSettings(companyId)

    const workcenters = await MrpWorkcenter.query()
      .where('is_active', true)
      .preload('moOperations')
      .orderBy('name', 'asc')

    const downtimeLogs = await MrpDowntimeLog.query()
      .preload('workcenter')
      .orderBy('occurred_on', 'desc')
      .orderBy('id', 'desc')
      .limit(50)

    const downtimeByWc = new Map<number, { total: number; unplanned: number }>()
    for (const log of downtimeLogs) {
      const cur = downtimeByWc.get(log.workcenterId) || { total: 0, unplanned: 0 }
      const mins = Number(log.durationMinutes || 0)
      cur.total += mins
      if (log.category === 'unplanned') cur.unplanned += mins
      downtimeByWc.set(log.workcenterId, cur)
    }

    const availableShiftMinutes =
      Number(settings.shiftHours || 8) *
      Number(settings.shiftsPerDay || 2) *
      60 *
      Number(settings.planningHorizonDays || 14)

    const oeeInputs: OeeWorkcenterInput[] = workcenters.map((wc) => {
      const ops = wc.moOperations || []
      const doneOps = ops.filter((o) => o.status === 'done')
      const blockedOps = ops.filter((o) => o.status === 'blocked')
      const plannedRunMinutes = doneOps.reduce((s, o) => s + Number(o.plannedDuration || 0), 0)
      const actualRunMinutes = doneOps.reduce(
        (s, o) => s + Number(o.actualDuration || o.plannedDuration || 0),
        0
      )
      const dt = downtimeByWc.get(wc.id) || { total: 0, unplanned: 0 }

      return {
        id: wc.id,
        code: wc.code,
        name: wc.name,
        plannedRunMinutes,
        actualRunMinutes,
        downtimeMinutes: dt.total,
        unplannedDowntimeMinutes: dt.unplanned,
        completedOps: doneOps.length,
        blockedOps: blockedOps.length,
        availableShiftMinutes,
      }
    })

    const oee = MrpAnalyticsEngine.computeWorkcenterOee(
      oeeInputs,
      Number(settings.standardOeeTarget || 85)
    )

    const recentOrders = await ManufacturingOrder.query()
      .whereNot('status', 'cancelled')
      .preload('product')
      .preload('lines', (lq) => lq.preload('product'))
      .preload('operations', (oq) => oq.preload('workcenter'))
      .orderBy('id', 'desc')
      .limit(25)

    const costInputs: OrderCostInput[] = recentOrders.map((mo) => {
      const plannedMaterialCost = mo.lines.reduce(
        (sum, l) => sum + Number(l.plannedQty || 0) * Number(l.product?.cost || 0),
        0
      )
      const actualMaterialCost = mo.lines.reduce((sum, l) => {
        const qty =
          mo.status === 'done' && Number(l.consumedQty || 0) <= 0
            ? Number(l.plannedQty || 0)
            : Number(l.consumedQty || 0)
        return sum + qty * Number(l.product?.cost || 0)
      }, 0)

      const plannedLaborCost = mo.operations.reduce(
        (sum, op) =>
          sum + (Number(op.plannedDuration || 0) / 60) * Number(op.workcenter?.costPerHour || 0),
        0
      )
      const actualLaborCost = mo.operations.reduce(
        (sum, op) =>
          sum + (Number(op.actualDuration || 0) / 60) * Number(op.workcenter?.costPerHour || 0),
        0
      )

      return {
        id: mo.id,
        ref: mo.ref,
        productName: mo.product?.name || `Ürün #${mo.productId}`,
        productQty: Number(mo.productQty || 0),
        status: mo.status,
        orderDate: mo.orderDate,
        plannedMaterialCost,
        actualMaterialCost,
        plannedLaborCost,
        actualLaborCost,
      }
    })

    const costVariances = MrpAnalyticsEngine.computeOrderCostVariances(costInputs)

    return {
      settings,
      workcenters,
      oee,
      costVariances,
      downtimeLogs,
    }
  }

  /**
   * Records a work center downtime event for OEE availability tracking.
   */
  async logDowntime(payload: {
    workcenterId: number
    category: DowntimeCategory
    reasonCode: string
    durationMinutes: number
    occurredOn?: string
    recordedBy?: string
    notes?: string | null
  }): Promise<MrpDowntimeLog> {
    return MrpDowntimeLog.create({
      workcenterId: payload.workcenterId,
      moOperationId: null,
      category: payload.category || 'unplanned',
      reasonCode: payload.reasonCode || 'breakdown',
      durationMinutes: Math.max(1, Number(payload.durationMinutes) || 1),
      occurredOn: payload.occurredOn || DateTime.now().toISODate() || '2026-01-01',
      recordedBy: payload.recordedBy || null,
      notes: payload.notes || null,
    })
  }
}

export const mrpEnterpriseService = new MrpEnterpriseService()
export default mrpEnterpriseService
