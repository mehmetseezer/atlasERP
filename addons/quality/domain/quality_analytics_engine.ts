/**
 * Enterprise Quality Management (QM / QMS) Pure Analytics Engine
 * Computes First-Pass Yield (FPY), PPM Defect Rate, SPC Cp/Cpk Capability,
 * Supplier Quality Scorecards (A/B/C/D), and 6M Root-Cause Pareto breakdown.
 */

export interface CheckAnalyticsInput {
  id: number
  productId: number
  productName: string
  operationType: string
  status: string
  actualMeasure: number | null
  toleranceMin: number | null
  toleranceMax: number | null
  normUnit: string | null
}

export interface AlertAnalyticsInput {
  id: number
  partnerId: number | null
  partnerName: string | null
  stage: string
  priority: number
  rootCauseType: string | null
}

export interface StageQualityRow {
  stageKey: string
  label: string
  total: number
  passed: number
  failed: number
  pending: number
  fpyPct: number
  ppm: number
}

export interface SpcCapabilityRow {
  productId: number
  productName: string
  unit: string
  sampleCount: number
  lsl: number
  usl: number
  mean: number
  stdDev: number
  cp: number
  cpk: number
  status: 'capable' | 'marginal' | 'incapable'
}

export interface SupplierScoreRow {
  partnerId: number
  partnerName: string
  totalAlerts: number
  openAlerts: number
  urgentAlerts: number
  score: number
  grade: 'A' | 'B' | 'C' | 'D'
}

export interface ParetoRow {
  causeKey: string
  label: string
  count: number
  sharePct: number
  cumulativePct: number
}

const STAGE_LABELS: Record<string, string> = {
  incoming: 'Giriş Kalite (Mal Kabul)',
  manufacturing: 'Proses & Üretim Kalite',
  delivery: 'Final & Sevkiyat Kalite',
}

const ROOT_CAUSE_LABELS: Record<string, string> = {
  material: 'Malzeme / Hammadde',
  machine: 'Makine / Ekipman',
  method: 'Metot / Proses',
  manpower: 'Operatör / İnsan',
  measurement: 'Ölçüm / Kalibrasyon',
  environment: 'Ortam / Çevre',
  other: 'Diğer / Belirtilmemiş',
}

export class QualityAnalyticsEngine {
  /**
   * Computes First-Pass Yield (FPY %) and PPM across Incoming, Manufacturing, and Delivery checks.
   */
  static computeStageMetrics(
    checks: CheckAnalyticsInput[],
    targetFpyPct: number
  ): {
    stages: StageQualityRow[]
    summary: {
      totalCompleted: number
      totalPassed: number
      totalFailed: number
      overallFpyPct: number
      overallPpm: number
      targetFpyPct: number
    }
  } {
    const stageKeys = ['incoming', 'manufacturing', 'delivery']
    const stages: StageQualityRow[] = stageKeys.map((key) => {
      const subset = checks.filter((c) => c.operationType === key)
      const passed = subset.filter((c) => c.status === 'pass').length
      const failed = subset.filter((c) => c.status === 'fail').length
      const pending = subset.filter((c) => c.status === 'none').length
      const completed = passed + failed
      const fpyPct = completed > 0 ? Number(((passed / completed) * 100).toFixed(1)) : 100
      const ppm = completed > 0 ? Math.round((failed / completed) * 1_000_000) : 0

      return {
        stageKey: key,
        label: STAGE_LABELS[key] || key,
        total: subset.length,
        passed,
        failed,
        pending,
        fpyPct,
        ppm,
      }
    })

    const totalPassed = checks.filter((c) => c.status === 'pass').length
    const totalFailed = checks.filter((c) => c.status === 'fail').length
    const totalCompleted = totalPassed + totalFailed
    const overallFpyPct =
      totalCompleted > 0 ? Number(((totalPassed / totalCompleted) * 100).toFixed(1)) : 100
    const overallPpm =
      totalCompleted > 0 ? Math.round((totalFailed / totalCompleted) * 1_000_000) : 0

    return {
      stages,
      summary: {
        totalCompleted,
        totalPassed,
        totalFailed,
        overallFpyPct,
        overallPpm,
        targetFpyPct: Number(targetFpyPct) || 98,
      },
    }
  }

  /**
   * Computes Statistical Process Control (SPC) Cp and Cpk from measured quality checks.
   */
  static computeSpcCapability(checks: CheckAnalyticsInput[]): SpcCapabilityRow[] {
    const grouped = new Map<
      number,
      {
        productId: number
        productName: string
        unit: string
        lsl: number
        usl: number
        values: number[]
      }
    >()

    for (const c of checks) {
      if (
        c.actualMeasure === null ||
        c.actualMeasure === undefined ||
        c.toleranceMin === null ||
        c.toleranceMax === null
      ) {
        continue
      }
      const val = Number(c.actualMeasure)
      const lsl = Number(c.toleranceMin)
      const usl = Number(c.toleranceMax)
      if (!Number.isFinite(val) || !Number.isFinite(lsl) || !Number.isFinite(usl) || usl <= lsl) {
        continue
      }

      const existing = grouped.get(c.productId)
      if (existing) {
        existing.values.push(val)
      } else {
        grouped.set(c.productId, {
          productId: c.productId,
          productName: c.productName,
          unit: c.normUnit || 'mm',
          lsl,
          usl,
          values: [val],
        })
      }
    }

    const rows: SpcCapabilityRow[] = []
    for (const item of grouped.values()) {
      const n = item.values.length
      if (n === 0) continue

      const mean = item.values.reduce((s, v) => s + v, 0) / n
      const variance =
        n > 1 ? item.values.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / (n - 1) : 0
      const stdDev = Math.sqrt(variance)

      let cp = 2.0
      let cpk = 2.0
      if (stdDev > 0) {
        cp = (item.usl - item.lsl) / (6 * stdDev)
        const cpu = (item.usl - mean) / (3 * stdDev)
        const cpl = (mean - item.lsl) / (3 * stdDev)
        cpk = Math.min(cpu, cpl)
      } else if (mean < item.lsl || mean > item.usl) {
        cp = 0
        cpk = 0
      }

      const roundedCp = Number(Math.max(0, cp).toFixed(2))
      const roundedCpk = Number(Math.max(0, cpk).toFixed(2))

      let status: 'capable' | 'marginal' | 'incapable' = 'capable'
      if (roundedCpk < 1.0) status = 'incapable'
      else if (roundedCpk < 1.33) status = 'marginal'

      rows.push({
        productId: item.productId,
        productName: item.productName,
        unit: item.unit,
        sampleCount: n,
        lsl: item.lsl,
        usl: item.usl,
        mean: Number(mean.toFixed(3)),
        stdDev: Number(stdDev.toFixed(4)),
        cp: roundedCp,
        cpk: roundedCpk,
        status,
      })
    }

    return rows.sort((a, b) => a.cpk - b.cpk)
  }

  /**
   * Computes Supplier Quality Scorecard (0-100, Grade A/B/C/D) based on NCR alerts.
   */
  static computeSupplierScorecards(alerts: AlertAnalyticsInput[]): SupplierScoreRow[] {
    const map = new Map<number, SupplierScoreRow>()

    for (const alert of alerts) {
      if (!alert.partnerId) continue
      const existing = map.get(alert.partnerId) || {
        partnerId: alert.partnerId,
        partnerName: alert.partnerName || `Cari #${alert.partnerId}`,
        totalAlerts: 0,
        openAlerts: 0,
        urgentAlerts: 0,
        score: 100,
        grade: 'A' as const,
      }

      existing.totalAlerts++
      if (alert.stage !== 'solved') existing.openAlerts++
      if (Number(alert.priority) >= 3) existing.urgentAlerts++
      map.set(alert.partnerId, existing)
    }

    const rows = Array.from(map.values()).map((row) => {
      // Penalty model: -5 per historical alert, -10 per open alert, -12 per urgent alert
      const penalty = row.totalAlerts * 5 + row.openAlerts * 10 + row.urgentAlerts * 12
      const score = Math.max(0, Math.min(100, 100 - penalty))
      let grade: 'A' | 'B' | 'C' | 'D' = 'A'
      if (score < 60) grade = 'D'
      else if (score < 75) grade = 'C'
      else if (score < 90) grade = 'B'

      return { ...row, score, grade }
    })

    return rows.sort((a, b) => a.score - b.score)
  }

  /**
   * Computes 6M Ishikawa Root-Cause Pareto breakdown.
   */
  static computeRootCausePareto(alerts: AlertAnalyticsInput[]): ParetoRow[] {
    const counts = new Map<string, number>()
    for (const a of alerts) {
      const key = a.rootCauseType || 'other'
      counts.set(key, (counts.get(key) || 0) + 1)
    }

    const total = alerts.length
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])

    let running = 0
    return sorted.map(([causeKey, count]) => {
      running += count
      const sharePct = total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0
      const cumulativePct = total > 0 ? Number(((running / total) * 100).toFixed(1)) : 0
      return {
        causeKey,
        label: ROOT_CAUSE_LABELS[causeKey] || causeKey,
        count,
        sharePct,
        cumulativePct,
      }
    })
  }
}
