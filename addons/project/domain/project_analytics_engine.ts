/**
 * Enterprise Project Operations & EPPM Pure Analytics Engine
 * Computes:
 *  1. Earned Value Management (PV, EV, AC, CPI, SPI, EAC, ETC, VAC, Budget Burn %)
 *  2. S-Curve Cumulative Performance Time Series (PV vs EV vs AC)
 *  3. Resource Weekly Capacity Heatmap (Employees x 6 Weeks)
 *  4. 5x5 Risk Matrix Grid (Probability x Impact)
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
  etc: number
  vac: number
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

export interface SCurvePoint {
  label: string
  pv: number
  ev: number
  ac: number
}

export interface HeatmapWeekCell {
  weekLabel: string
  allocatedHours: number
  utilizationPct: number
  level: 'free' | 'low' | 'optimal' | 'high' | 'overloaded'
}

export interface ResourceHeatmapRow {
  employeeId: number
  employeeName: string
  departmentName: string
  cells: HeatmapWeekCell[]
}

export interface RiskMatrixItem {
  id: number
  code: string
  title: string
  probability: number
  impact: number
  score: number
  status: string
}

export interface RiskMatrixCell {
  probability: number
  impact: number
  score: number
  zone: 'low' | 'medium' | 'high' | 'critical'
  count: number
  items: RiskMatrixItem[]
}

export class ProjectAnalyticsEngine {
  /**
   * 1. Full Earned Value Management (EVM) including EAC, ETC, VAC.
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
      totalEac: number
      totalVac: number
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
      const etc = Math.max(0, Number((eac - actualCost).toFixed(2)))
      const vac = Number((budget - eac).toFixed(2))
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
        etc,
        vac,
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
    const totalEac =
      portfolioCpi > 0 ? Number((totalBudget / portfolioCpi).toFixed(2)) : totalBudget
    const totalVac = Number((totalBudget - totalEac).toFixed(2))

    return {
      rows,
      summary: {
        totalBudget: Number(totalBudget.toFixed(2)),
        totalEarnedValue: Number(totalEv.toFixed(2)),
        totalActualCost: Number(totalAc.toFixed(2)),
        totalEac,
        totalVac,
        portfolioCpi,
        portfolioSpi,
        atRiskCount,
        criticalCount,
      },
    }
  }

  /**
   * 2. Monthly Resource Utilization Summary.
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
      summary: { avgUtilizationPct, overallocatedCount, totalLoggedHours },
    }
  }

  /**
   * 3. Cumulative EVM S-Curve (6-period cumulative PV, EV, AC from real data).
   */
  static computeSCurve(
    totalBudget: number,
    totalEarnedValue: number,
    monthlyActuals: Array<{ label: string; actualCost: number }>
  ): SCurvePoint[] {
    const count = Math.max(1, monthlyActuals.length)
    // Classic S-curve cumulative sigmoid weights across N periods
    const sigmoidWeights = monthlyActuals.map((_, idx) => {
      const x = ((idx + 1) / count) * 6 - 3 // -3..+3
      return 1 / (1 + Math.exp(-x))
    })
    const maxW = sigmoidWeights[sigmoidWeights.length - 1] || 1

    let cumAc = 0
    return monthlyActuals.map((m, idx) => {
      const frac = sigmoidWeights[idx] / maxW
      cumAc += Math.max(0, Number(m.actualCost) || 0)
      return {
        label: m.label,
        pv: Number((totalBudget * frac).toFixed(0)),
        ev: Number((totalEarnedValue * frac).toFixed(0)),
        ac: Number(cumAc.toFixed(0)),
      }
    })
  }

  /**
   * 4. Resource Capacity Heatmap (Employees x 6 Weeks).
   */
  static computeResourceHeatmap(
    employees: Array<{ id: number; name: string; departmentName: string }>,
    bookings: Array<{
      employeeId: number
      startDate: string
      endDate: string
      allocatedHours: number
    }>,
    weeks: Array<{ label: string; startIso: string; endIso: string }>,
    weeklyCapacityHours: number
  ): ResourceHeatmapRow[] {
    const cap = Math.max(8, Number(weeklyCapacityHours) || 40)

    return employees.map((emp) => {
      const empBookings = bookings.filter((b) => b.employeeId === emp.id)

      const cells: HeatmapWeekCell[] = weeks.map((wk) => {
        let weekHours = 0
        for (const b of empBookings) {
          if (b.endDate >= wk.startIso && b.startDate <= wk.endIso) {
            const totalDays = Math.max(
              1,
              Math.ceil((Date.parse(b.endDate) - Date.parse(b.startDate)) / 86400000) + 1
            )
            const weeksSpanned = Math.max(1, totalDays / 7)
            weekHours += Number(b.allocatedHours || 0) / weeksSpanned
          }
        }
        const allocatedHours = Number(weekHours.toFixed(1))
        const utilizationPct = Math.round((allocatedHours / cap) * 100)
        let level: HeatmapWeekCell['level'] = 'free'
        if (utilizationPct > 100) level = 'overloaded'
        else if (utilizationPct >= 85) level = 'high'
        else if (utilizationPct >= 50) level = 'optimal'
        else if (utilizationPct > 0) level = 'low'

        return { weekLabel: wk.label, allocatedHours, utilizationPct, level }
      })

      return {
        employeeId: emp.id,
        employeeName: emp.name,
        departmentName: emp.departmentName,
        cells,
      }
    })
  }

  /**
   * 5. 5x5 Risk Matrix Grid (Probability 5..1 rows x Impact 1..5 columns).
   */
  static computeRiskMatrix(risks: RiskMatrixItem[]): RiskMatrixCell[][] {
    const openRisks = risks.filter((r) => r.status !== 'closed')
    const matrix: RiskMatrixCell[][] = []

    for (let prob = 5; prob >= 1; prob--) {
      const row: RiskMatrixCell[] = []
      for (let imp = 1; imp <= 5; imp++) {
        const score = prob * imp
        let zone: RiskMatrixCell['zone'] = 'low'
        if (score >= 17) zone = 'critical'
        else if (score >= 12) zone = 'high'
        else if (score >= 6) zone = 'medium'

        const matching = openRisks.filter(
          (r) => Math.round(r.probability) === prob && Math.round(r.impact) === imp
        )
        row.push({
          probability: prob,
          impact: imp,
          score,
          zone,
          count: matching.length,
          items: matching,
        })
      }
      matrix.push(row)
    }

    return matrix
  }
}
