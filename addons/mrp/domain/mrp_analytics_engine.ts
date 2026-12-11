/**
 * Enterprise MRP Analytics & Planning Domain Engine
 * Pure functions for BOM Net Shortage Explosion, Work Center Capacity Load,
 * OEE (Availability x Performance x Quality), and MO Planned vs Actual Cost Variance.
 */

export const DOWNTIME_CATEGORY_LABELS: Record<string, { label: string; color: string }> = {
  unplanned: { label: 'Plansız Arıza', color: 'rose' },
  planned: { label: 'Planlı Bakım', color: 'blue' },
  changeover: { label: 'Kalıp / Setup Değişimi', color: 'amber' },
  material_wait: { label: 'Malzeme Bekleme', color: 'neutral' },
}

export const DOWNTIME_REASON_LABELS: Record<string, string> = {
  breakdown: 'Mekanik / Elektrik Arızası',
  tooling: 'Takım / Kalıp Değişimi',
  material_shortage: 'Hammadde Tedarik Gecikmesi',
  operator_absent: 'Operatör / Vardiya Bekleme',
  quality_hold: 'Kalite Kontrol Durdurması',
  preventive_pm: 'Periyodik Bakım',
  other: 'Diğer Duruş',
}

export interface ShortageInputLine {
  productId: number
  productName: string
  sku: string
  unitCost: number
  plannedQty: number
  consumedQty: number
  moRef: string
}

export interface BomShortageRow {
  productId: number
  productName: string
  sku: string
  requiredQty: number
  consumedQty: number
  remainingDemand: number
  onHandQty: number
  netShortage: number
  estimatedShortageValue: number
  coveragePct: number
  status: 'ok' | 'low' | 'shortage'
  moCount: number
  moRefs: string[]
}

export interface CapacityWorkcenterInput {
  id: number
  code: string
  name: string
  capacity: number
  timeEfficiency: number
  costPerHour: number
  scheduledMinutes: number
  activeOperationCount: number
  pendingOperationCount: number
}

export interface WorkcenterCapacityRow {
  id: number
  code: string
  name: string
  effectiveCapacity: number
  availableMinutes: number
  scheduledMinutes: number
  freeMinutes: number
  utilizationPct: number
  status: 'normal' | 'high' | 'overloaded'
  activeOperationCount: number
  pendingOperationCount: number
}

export interface OeeWorkcenterInput {
  id: number
  code: string
  name: string
  plannedRunMinutes: number
  actualRunMinutes: number
  downtimeMinutes: number
  unplannedDowntimeMinutes: number
  completedOps: number
  blockedOps: number
  availableShiftMinutes: number
}

export interface WorkcenterOeeRow {
  id: number
  code: string
  name: string
  availabilityPct: number
  performancePct: number
  qualityPct: number
  oeePct: number
  targetGapPct: number
  downtimeMinutes: number
  unplannedDowntimeMinutes: number
  completedOps: number
  status: 'excellent' | 'target' | 'warning' | 'critical'
}

export interface OrderCostInput {
  id: number
  ref: string
  productName: string
  productQty: number
  status: string
  orderDate: string
  plannedMaterialCost: number
  actualMaterialCost: number
  plannedLaborCost: number
  actualLaborCost: number
}

export interface OrderCostVarianceRow {
  id: number
  ref: string
  productName: string
  productQty: number
  status: string
  orderDate: string
  plannedMaterialCost: number
  actualMaterialCost: number
  plannedLaborCost: number
  actualLaborCost: number
  totalPlannedCost: number
  totalActualCost: number
  varianceAmount: number
  variancePct: number
  statusFlag: 'under' | 'on_target' | 'over'
}

export class MrpAnalyticsEngine {
  /**
   * Explodes open Manufacturing Order component lines against live warehouse stock
   * to calculate net material shortages and purchasing recommendations.
   */
  static computeBomNetShortages(
    lines: ShortageInputLine[],
    stockOnHandMap: Map<number, number>
  ): {
    rows: BomShortageRow[]
    summary: {
      totalComponents: number
      shortageCount: number
      coveredCount: number
      totalShortageValue: number
    }
  } {
    const grouped = new Map<
      number,
      {
        productId: number
        productName: string
        sku: string
        unitCost: number
        requiredQty: number
        consumedQty: number
        moRefs: Set<string>
      }
    >()

    for (const line of lines) {
      const existing = grouped.get(line.productId)
      const planned = Math.max(0, Number(line.plannedQty) || 0)
      const consumed = Math.max(0, Number(line.consumedQty) || 0)
      if (existing) {
        existing.requiredQty += planned
        existing.consumedQty += consumed
        existing.moRefs.add(line.moRef)
      } else {
        grouped.set(line.productId, {
          productId: line.productId,
          productName: line.productName,
          sku: line.sku,
          unitCost: Math.max(0, Number(line.unitCost) || 0),
          requiredQty: planned,
          consumedQty: consumed,
          moRefs: new Set([line.moRef]),
        })
      }
    }

    const rows: BomShortageRow[] = []
    let shortageCount = 0
    let coveredCount = 0
    let totalShortageValue = 0

    for (const item of grouped.values()) {
      const remainingDemand = Math.max(0, Number((item.requiredQty - item.consumedQty).toFixed(2)))
      const onHandQty = Number((stockOnHandMap.get(item.productId) ?? 0).toFixed(2))
      const netShortage = Math.max(0, Number((remainingDemand - onHandQty).toFixed(2)))
      const estimatedShortageValue = Number((netShortage * item.unitCost).toFixed(2))

      let coveragePct = 100
      if (remainingDemand > 0) {
        coveragePct = Math.min(100, Math.round((Math.max(0, onHandQty) / remainingDemand) * 100))
      }

      let status: 'ok' | 'low' | 'shortage' = 'ok'
      if (netShortage > 0) {
        status = 'shortage'
        shortageCount++
        totalShortageValue += estimatedShortageValue
      } else if (remainingDemand > 0 && onHandQty < remainingDemand * 1.2) {
        status = 'low'
        coveredCount++
      } else {
        coveredCount++
      }

      rows.push({
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        requiredQty: Number(item.requiredQty.toFixed(2)),
        consumedQty: Number(item.consumedQty.toFixed(2)),
        remainingDemand,
        onHandQty,
        netShortage,
        estimatedShortageValue,
        coveragePct,
        status,
        moCount: item.moRefs.size,
        moRefs: Array.from(item.moRefs).slice(0, 4),
      })
    }

    rows.sort((a, b) => b.netShortage - a.netShortage || b.remainingDemand - a.remainingDemand)

    return {
      rows,
      summary: {
        totalComponents: rows.length,
        shortageCount,
        coveredCount,
        totalShortageValue: Number(totalShortageValue.toFixed(2)),
      },
    }
  }

  /**
   * Calculates Finite Capacity Planning load per work center over the configured horizon.
   */
  static computeWorkcenterCapacity(
    workcenters: CapacityWorkcenterInput[],
    shiftHours: number,
    shiftsPerDay: number,
    horizonDays: number
  ): {
    rows: WorkcenterCapacityRow[]
    summary: {
      totalWorkcenters: number
      overloadedCount: number
      avgUtilizationPct: number
      totalScheduledHours: number
    }
  } {
    const safeShiftHours = Math.max(1, Number(shiftHours) || 8)
    const safeShifts = Math.max(1, Number(shiftsPerDay) || 1)
    const safeHorizon = Math.max(1, Number(horizonDays) || 14)

    const rows: WorkcenterCapacityRow[] = workcenters.map((wc) => {
      const cap = Math.max(0.1, Number(wc.capacity) || 1)
      const eff = Math.max(10, Number(wc.timeEfficiency) || 100)
      const effectiveCapacity = Number(((cap * eff) / 100).toFixed(2))
      const availableMinutes = Math.round(
        safeShiftHours * safeShifts * 60 * safeHorizon * effectiveCapacity
      )
      const scheduledMinutes = Math.round(Math.max(0, Number(wc.scheduledMinutes) || 0))
      const freeMinutes = Math.max(0, availableMinutes - scheduledMinutes)
      const utilizationPct =
        availableMinutes > 0 ? Math.round((scheduledMinutes / availableMinutes) * 100) : 0

      let status: 'normal' | 'high' | 'overloaded' = 'normal'
      if (utilizationPct > 100) status = 'overloaded'
      else if (utilizationPct >= 80) status = 'high'

      return {
        id: wc.id,
        code: wc.code,
        name: wc.name,
        effectiveCapacity,
        availableMinutes,
        scheduledMinutes,
        freeMinutes,
        utilizationPct,
        status,
        activeOperationCount: wc.activeOperationCount,
        pendingOperationCount: wc.pendingOperationCount,
      }
    })

    rows.sort((a, b) => b.utilizationPct - a.utilizationPct)

    const overloadedCount = rows.filter((r) => r.status === 'overloaded').length
    const avgUtilizationPct =
      rows.length > 0
        ? Math.round(rows.reduce((sum, r) => sum + r.utilizationPct, 0) / rows.length)
        : 0
    const totalScheduledHours = Number(
      (rows.reduce((sum, r) => sum + r.scheduledMinutes, 0) / 60).toFixed(1)
    )

    return {
      rows,
      summary: {
        totalWorkcenters: rows.length,
        overloadedCount,
        avgUtilizationPct,
        totalScheduledHours,
      },
    }
  }

  /**
   * Computes OEE = Availability x Performance x Quality per work center.
   */
  static computeWorkcenterOee(
    workcenters: OeeWorkcenterInput[],
    targetOeePct: number
  ): {
    rows: WorkcenterOeeRow[]
    summary: {
      plantOeePct: number
      avgAvailabilityPct: number
      avgPerformancePct: number
      avgQualityPct: number
      totalDowntimeMinutes: number
      targetOeePct: number
    }
  } {
    const target = Math.max(1, Math.min(100, Number(targetOeePct) || 85))

    const rows: WorkcenterOeeRow[] = workcenters.map((wc) => {
      const shiftMin = Math.max(60, Number(wc.availableShiftMinutes) || 480)
      const downtime = Math.max(0, Number(wc.downtimeMinutes) || 0)
      const unplannedDowntime = Math.max(0, Number(wc.unplannedDowntimeMinutes) || 0)

      // Availability = (Available Time - Downtime) / Available Time
      const availabilityPct = Math.max(
        0,
        Math.min(
          100,
          Number((((shiftMin - Math.min(shiftMin, downtime)) / shiftMin) * 100).toFixed(1))
        )
      )

      // Performance = Planned Run Time / Actual Run Time (capped at 100%)
      let performancePct = 100
      if (wc.actualRunMinutes > 0 && wc.plannedRunMinutes > 0) {
        performancePct = Math.max(
          0,
          Math.min(100, Number(((wc.plannedRunMinutes / wc.actualRunMinutes) * 100).toFixed(1)))
        )
      }

      // Quality = Completed Ops / (Completed Ops + Blocked/Defect Ops)
      const totalChecked = wc.completedOps + wc.blockedOps
      const qualityPct =
        totalChecked > 0 ? Number(((wc.completedOps / totalChecked) * 100).toFixed(1)) : 100

      const oeePct = Number(
        ((availabilityPct / 100) * (performancePct / 100) * (qualityPct / 100) * 100).toFixed(1)
      )
      const targetGapPct = Number((oeePct - target).toFixed(1))

      let status: 'excellent' | 'target' | 'warning' | 'critical' = 'target'
      if (oeePct >= target) status = 'excellent'
      else if (oeePct >= target - 10) status = 'target'
      else if (oeePct >= target - 25) status = 'warning'
      else status = 'critical'

      return {
        id: wc.id,
        code: wc.code,
        name: wc.name,
        availabilityPct,
        performancePct,
        qualityPct,
        oeePct,
        targetGapPct,
        downtimeMinutes: Math.round(downtime),
        unplannedDowntimeMinutes: Math.round(unplannedDowntime),
        completedOps: wc.completedOps,
        status,
      }
    })

    const count = rows.length
    const plantOeePct =
      count > 0 ? Number((rows.reduce((s, r) => s + r.oeePct, 0) / count).toFixed(1)) : 0
    const avgAvailabilityPct =
      count > 0 ? Number((rows.reduce((s, r) => s + r.availabilityPct, 0) / count).toFixed(1)) : 0
    const avgPerformancePct =
      count > 0 ? Number((rows.reduce((s, r) => s + r.performancePct, 0) / count).toFixed(1)) : 0
    const avgQualityPct =
      count > 0 ? Number((rows.reduce((s, r) => s + r.qualityPct, 0) / count).toFixed(1)) : 0
    const totalDowntimeMinutes = rows.reduce((s, r) => s + r.downtimeMinutes, 0)

    return {
      rows,
      summary: {
        plantOeePct,
        avgAvailabilityPct,
        avgPerformancePct,
        avgQualityPct,
        totalDowntimeMinutes,
        targetOeePct: target,
      },
    }
  }

  /**
   * Computes Planned vs Actual Manufacturing Order Cost Variance (Material + Labor).
   */
  static computeOrderCostVariances(orders: OrderCostInput[]): {
    rows: OrderCostVarianceRow[]
    summary: {
      totalPlannedCost: number
      totalActualCost: number
      totalVariance: number
      overBudgetCount: number
    }
  } {
    let totalPlannedCost = 0
    let totalActualCost = 0
    let overBudgetCount = 0

    const rows: OrderCostVarianceRow[] = orders.map((o) => {
      const plannedMat = Number((Number(o.plannedMaterialCost) || 0).toFixed(2))
      const actualMat = Number((Number(o.actualMaterialCost) || 0).toFixed(2))
      const plannedLab = Number((Number(o.plannedLaborCost) || 0).toFixed(2))
      const actualLab = Number((Number(o.actualLaborCost) || 0).toFixed(2))

      const plannedTotal = Number((plannedMat + plannedLab).toFixed(2))
      const actualTotal = Number((actualMat + actualLab).toFixed(2))
      const varianceAmount = Number((actualTotal - plannedTotal).toFixed(2))
      const variancePct =
        plannedTotal > 0 ? Number(((varianceAmount / plannedTotal) * 100).toFixed(1)) : 0

      let statusFlag: 'under' | 'on_target' | 'over' = 'on_target'
      if (variancePct > 5) {
        statusFlag = 'over'
        overBudgetCount++
      } else if (variancePct < -5) {
        statusFlag = 'under'
      }

      totalPlannedCost += plannedTotal
      totalActualCost += actualTotal

      return {
        id: o.id,
        ref: o.ref,
        productName: o.productName,
        productQty: o.productQty,
        status: o.status,
        orderDate: o.orderDate,
        plannedMaterialCost: plannedMat,
        actualMaterialCost: actualMat,
        plannedLaborCost: plannedLab,
        actualLaborCost: actualLab,
        totalPlannedCost: plannedTotal,
        totalActualCost: actualTotal,
        varianceAmount,
        variancePct,
        statusFlag,
      }
    })

    return {
      rows,
      summary: {
        totalPlannedCost: Number(totalPlannedCost.toFixed(2)),
        totalActualCost: Number(totalActualCost.toFixed(2)),
        totalVariance: Number((totalActualCost - totalPlannedCost).toFixed(2)),
        overBudgetCount,
      },
    }
  }
}
