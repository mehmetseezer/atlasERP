/**
 * Enterprise Project Operations & EPPM Pure Analytics Engine
 * Computes Earned Value Management (PV, EV, AC, CPI, SPI, EAC, Budget Burn %),
 * Resource Utilization Heat Map, and Portfolio Health Rollups.
 */

export interface ProjectEvmInput {
  id: number
  code: string
  name: string
  status: string
  budget: number
  startDate: string | null
  deadline: string | null
  progressPct: number
  loggedHours: number
  estimatedHours: number
  openRiskCount: number
  billedMilestonesAmount: number
}

export interface ProjectEvmRow {
  id: number
  code: string
  name: string
  status: string
  budget: number
  plannedValue: number
  earnedValue: number
  actualCost: number
  cpi: number
  spi: number
  eac: number
  budgetBurnPct: number
  progressPct: number
  loggedHours: number
  estimatedHours: number
  openRiskCount: number
  billedMilestonesAmount: number
  health: 'healthy' | 'at_risk' | 'critical'
}

export interface ResourceUtilizationInput {
  employeeId: number
  employeeName: string
  departmentName: string
  loggedHours: number
  projectCount: number
}

export interface ResourceUtilizationRow {
  employeeId: number
  employeeName: string
  departmentName: string
  loggedHours: number
  capacityHours: number
  utilizationPct: number
  projectCount: number
  status: 'underutilized' | 'optimal' | 'overallocated'
}

export class ProjectAnalyticsEngine {
  /**
   * Calculates Earned Value Management (EVM) metrics across all projects.
   */
  static computePortfolioEvm(
    projects: ProjectEvmInput[],
    hourlyRate: number,
    budgetWarningThresholdPct: number,
    referenceDateIso: string
  ): {
    rows: ProjectEvmRow[]
    summary: {
      totalBudget: number
      totalEarnedValue: number
      totalActualCost: number
      portfolioCpi: number
      portfolioSpi: number
      atRiskCount: number
      criticalCount: number
    }
  } {
    const rate = Math.max(1, Number(hourlyRate) || 1250)
    const warnThreshold = Math.max(50, Math.min(100, Number(budgetWarningThresholdPct) || 85))
    const refMs = Date.parse(referenceDateIso) || Date.now()

    let totalBudget = 0
    let totalPv = 0
    let totalEv = 0
    let totalAc = 0
    let atRiskCount = 0
    let criticalCount = 0

    const rows: ProjectEvmRow[] = projects.map((p) => {
      const budget = Math.max(0, Number(p.budget) || 0)
      const progressPct = Math.max(0, Math.min(100, Number(p.progressPct) || 0))
      const loggedHours = Math.max(0, Number(p.loggedHours) || 0)
      const estimatedHours = Math.max(0, Number(p.estimatedHours) || 0)

      // Schedule fraction for Planned Value (PV)
      let scheduleFraction = progressPct / 100
      if (p.startDate && p.deadline) {
        const startMs = Date.parse(p.startDate)
        const endMs = Date.parse(p.deadline)
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
          scheduleFraction = Math.max(0, Math.min(1, (refMs - startMs) / (endMs - startMs)))
        }
      }

      const plannedValue = Number((budget * scheduleFraction).toFixed(2))
      const earnedValue = Number(((budget * progressPct) / 100).toFixed(2))
      const actualCost = Number((loggedHours * rate).toFixed(2))

      const cpi = actualCost > 0 ? Number((earnedValue / actualCost).toFixed(2)) : 1.0
      const spi = plannedValue > 0 ? Number((earnedValue / plannedValue).toFixed(2)) : 1.0
      const eac = cpi > 0 ? Number((budget / cpi).toFixed(2)) : budget
      const budgetBurnPct = budget > 0 ? Math.min(200, Math.round((actualCost / budget) * 100)) : 0

      let health: 'healthy' | 'at_risk' | 'critical' = 'healthy'
      if (
        (actualCost > 0 && cpi < 0.85) ||
        (plannedValue > 0 && spi < 0.8) ||
        budgetBurnPct > 100
      ) {
        health = 'critical'
        criticalCount++
      } else if (
        (actualCost > 0 && cpi < 0.95) ||
        (plannedValue > 0 && spi < 0.9) ||
        budgetBurnPct >= warnThreshold
      ) {
        health = 'at_risk'
        atRiskCount++
      }

      totalBudget += budget
      totalPv += plannedValue
      totalEv += earnedValue
      totalAc += actualCost

      return {
        id: p.id,
        code: p.code,
        name: p.name,
        status: p.status,
        budget,
        plannedValue,
        earnedValue,
        actualCost,
        cpi,
        spi,
        eac,
        budgetBurnPct,
        progressPct,
        loggedHours: Number(loggedHours.toFixed(1)),
        estimatedHours: Number(estimatedHours.toFixed(1)),
        openRiskCount: p.openRiskCount,
        billedMilestonesAmount: Number(p.billedMilestonesAmount.toFixed(2)),
        health,
      }
    })

    const portfolioCpi = totalAc > 0 ? Number((totalEv / totalAc).toFixed(2)) : 1.0
    const portfolioSpi = totalPv > 0 ? Number((totalEv / totalPv).toFixed(2)) : 1.0

    return {
      rows,
      summary: {
        totalBudget: Number(totalBudget.toFixed(2)),
        totalEarnedValue: Number(totalEv.toFixed(2)),
        totalActualCost: Number(totalAc.toFixed(2)),
        portfolioCpi,
        portfolioSpi,
        atRiskCount,
        criticalCount,
      },
    }
  }

  /**
   * Computes monthly Resource Utilization (%) against team capacity.
   */
  static computeResourceUtilization(
    resources: ResourceUtilizationInput[],
    weeklyCapacityHours: number,
    targetUtilizationPct: number
  ): {
    rows: ResourceUtilizationRow[]
    summary: {
      avgUtilizationPct: number
      overallocatedCount: number
      totalLoggedHours: number
    }
  } {
    // Standard 4-week monthly capacity window
    const monthlyCapacity = Math.max(8, (Number(weeklyCapacityHours) || 40) * 4)
    const target = Math.max(20, Math.min(100, Number(targetUtilizationPct) || 80))

    const rows: ResourceUtilizationRow[] = resources.map((r) => {
      const logged = Math.max(0, Number(r.loggedHours) || 0)
      const utilizationPct = Math.round((logged / monthlyCapacity) * 100)
      let status: 'underutilized' | 'optimal' | 'overallocated' = 'optimal'
      if (utilizationPct > 100) status = 'overallocated'
      else if (utilizationPct < target - 25) status = 'underutilized'

      return {
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        departmentName: r.departmentName,
        loggedHours: Number(logged.toFixed(1)),
        capacityHours: monthlyCapacity,
        utilizationPct,
        projectCount: r.projectCount,
        status,
      }
    })

    rows.sort((a, b) => b.utilizationPct - a.utilizationPct)

    const avgUtilizationPct =
      rows.length > 0 ? Math.round(rows.reduce((s, r) => s + r.utilizationPct, 0) / rows.length) : 0
    const overallocatedCount = rows.filter((r) => r.status === 'overallocated').length
    const totalLoggedHours = Number(rows.reduce((s, r) => s + r.loggedHours, 0).toFixed(1))

    return {
      rows,
      summary: {
        avgUtilizationPct,
        overallocatedCount,
        totalLoggedHours,
      },
    }
  }
}
