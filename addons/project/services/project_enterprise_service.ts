import { DateTime } from 'luxon'
import Project from '../models/project.ts'
import ProjectTimesheet from '../models/project_timesheet.ts'
import ProjectSetting from '../models/project_setting.ts'
import ProjectMilestone, { type MilestoneStatus } from '../models/project_milestone.ts'
import ProjectRisk, { type RaidEntryType, type RaidStatus } from '../models/project_risk.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import { DEFAULT_PROJECT_CONFIG } from '../constants.ts'
import {
  ProjectAnalyticsEngine,
  type ProjectEvmInput,
  type ResourceUtilizationInput,
} from '../domain/project_analytics_engine.ts'

export class ProjectEnterpriseService {
  /**
   * Gets or creates persistent Project settings per company.
   */
  async getOrCreateSettings(companyId: number): Promise<ProjectSetting> {
    const cid = companyId || 1
    let setting = await ProjectSetting.query().where('company_id', cid).first()
    if (!setting) {
      setting = await ProjectSetting.create({
        companyId: cid,
        projectCodePrefix: DEFAULT_PROJECT_CONFIG.projectCodePrefix,
        defaultHourlyRate: DEFAULT_PROJECT_CONFIG.defaultHourlyRate,
        defaultBillingType: 'time_and_material',
        targetUtilizationPct: 80,
        weeklyCapacityHours: 40,
        budgetWarningThresholdPct: 85,
        enableTimeTracking: DEFAULT_PROJECT_CONFIG.enableTimeTracking,
        requireTimesheetApproval: false,
        autoCreateFromSales: DEFAULT_PROJECT_CONFIG.autoCreateFromSales,
        enableDeadlineAlerts: DEFAULT_PROJECT_CONFIG.enableDeadlineAlerts,
      })
    }
    return setting
  }

  /**
   * Persists Project settings for a company.
   */
  async updateSettings(
    companyId: number,
    payload: {
      projectCodePrefix?: string
      defaultHourlyRate?: number
      defaultBillingType?: 'time_and_material' | 'fixed_price' | 'non_billable'
      targetUtilizationPct?: number
      weeklyCapacityHours?: number
      budgetWarningThresholdPct?: number
      enableTimeTracking?: boolean
      requireTimesheetApproval?: boolean
      autoCreateFromSales?: boolean
      enableDeadlineAlerts?: boolean
    }
  ): Promise<ProjectSetting> {
    const setting = await this.getOrCreateSettings(companyId)
    if (payload.projectCodePrefix !== undefined) {
      setting.projectCodePrefix =
        payload.projectCodePrefix.trim() || DEFAULT_PROJECT_CONFIG.projectCodePrefix
    }
    if (payload.defaultHourlyRate !== undefined) {
      setting.defaultHourlyRate = Math.max(1, Number(payload.defaultHourlyRate) || 1250)
    }
    if (
      payload.defaultBillingType &&
      ['time_and_material', 'fixed_price', 'non_billable'].includes(payload.defaultBillingType)
    ) {
      setting.defaultBillingType = payload.defaultBillingType
    }
    if (payload.targetUtilizationPct !== undefined) {
      setting.targetUtilizationPct = Math.max(
        20,
        Math.min(100, Number(payload.targetUtilizationPct) || 80)
      )
    }
    if (payload.weeklyCapacityHours !== undefined) {
      setting.weeklyCapacityHours = Math.max(
        8,
        Math.min(80, Number(payload.weeklyCapacityHours) || 40)
      )
    }
    if (payload.budgetWarningThresholdPct !== undefined) {
      setting.budgetWarningThresholdPct = Math.max(
        50,
        Math.min(100, Number(payload.budgetWarningThresholdPct) || 85)
      )
    }
    if (payload.enableTimeTracking !== undefined) {
      setting.enableTimeTracking = payload.enableTimeTracking
    }
    if (payload.requireTimesheetApproval !== undefined) {
      setting.requireTimesheetApproval = payload.requireTimesheetApproval
    }
    if (payload.autoCreateFromSales !== undefined) {
      setting.autoCreateFromSales = payload.autoCreateFromSales
    }
    if (payload.enableDeadlineAlerts !== undefined) {
      setting.enableDeadlineAlerts = payload.enableDeadlineAlerts
    }

    await setting.save()
    return setting
  }

  /**
   * Portfolio EVM (CPI/SPI) & Resource Utilization Analytics Workspace.
   */
  async getAnalyticsWorkspace(companyId: number) {
    const settings = await this.getOrCreateSettings(companyId)
    const projects = await Project.query()
      .preload('tasks')
      .preload('timesheets')
      .orderBy('id', 'desc')

    const openRisks = await ProjectRisk.query().whereNot('status', 'closed')
    const riskCountByProject = new Map<number, number>()
    for (const r of openRisks) {
      riskCountByProject.set(r.projectId, (riskCountByProject.get(r.projectId) || 0) + 1)
    }

    const billedMilestones = await ProjectMilestone.query().where('status', 'billed')
    const billedByProject = new Map<number, number>()
    for (const ms of billedMilestones) {
      billedByProject.set(
        ms.projectId,
        (billedByProject.get(ms.projectId) || 0) + Number(ms.billingAmount || 0)
      )
    }

    const evmInputs: ProjectEvmInput[] = projects.map((p) => {
      const loggedHours = (p.timesheets || []).reduce((s, ts) => s + Number(ts.hours || 0), 0)
      const estimatedHours = (p.tasks || []).reduce((s, t) => s + Number(t.estimatedHours || 0), 0)
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        status: p.status,
        budget: Number(p.budget || 0),
        startDate: p.startDate,
        deadline: p.deadline,
        progressPct: p.progressPercentage,
        loggedHours,
        estimatedHours,
        openRiskCount: riskCountByProject.get(p.id) || 0,
        billedMilestonesAmount: billedByProject.get(p.id) || 0,
      }
    })

    const todayIso = DateTime.now().toISODate() || '2026-01-01'
    const evm = ProjectAnalyticsEngine.computePortfolioEvm(
      evmInputs,
      Number(settings.defaultHourlyRate || 1250),
      Number(settings.budgetWarningThresholdPct || 85),
      todayIso
    )

    // Resource utilization over the last 30 days
    const sinceIso = DateTime.now().minus({ days: 30 }).toISODate() || '2026-01-01'
    const recentSheets = await ProjectTimesheet.query()
      .where('date', '>=', sinceIso)
      .preload('employee', (eq) => eq.preload('department'))

    const empMap = new Map<
      number,
      { employeeName: string; departmentName: string; loggedHours: number; projects: Set<number> }
    >()
    for (const ts of recentSheets) {
      if (!ts.employeeId) continue
      const cur = empMap.get(ts.employeeId) || {
        employeeName: ts.employee?.name || `Çalışan #${ts.employeeId}`,
        departmentName: ts.employee?.department?.name || 'Genel',
        loggedHours: 0,
        projects: new Set<number>(),
      }
      cur.loggedHours += Number(ts.hours || 0)
      cur.projects.add(ts.projectId)
      empMap.set(ts.employeeId, cur)
    }

    const resourceInputs: ResourceUtilizationInput[] = Array.from(empMap.entries()).map(
      ([employeeId, v]) => ({
        employeeId,
        employeeName: v.employeeName,
        departmentName: v.departmentName,
        loggedHours: v.loggedHours,
        projectCount: v.projects.size,
      })
    )

    const utilization = ProjectAnalyticsEngine.computeResourceUtilization(
      resourceInputs,
      Number(settings.weeklyCapacityHours || 40),
      Number(settings.targetUtilizationPct || 80)
    )

    return {
      settings,
      evm,
      utilization,
      openRiskCount: openRisks.length,
    }
  }

  /**
   * Milestones & Fixed-Price Billing Workspace.
   */
  async getMilestonesWorkspace(statusFilter: string) {
    const allItems = await ProjectMilestone.query()
      .preload('project')
      .orderBy('due_date', 'asc')
      .orderBy('id', 'desc')

    const projects = await Project.query().orderBy('name', 'asc')

    const counts = {
      all: allItems.length,
      planned: allItems.filter((m) => m.status === 'planned').length,
      in_progress: allItems.filter((m) => m.status === 'in_progress').length,
      ready_to_bill: allItems.filter((m) => m.status === 'ready_to_bill').length,
      billed: allItems.filter((m) => m.status === 'billed').length,
    }

    const readyToBillTotal = allItems
      .filter((m) => m.status === 'ready_to_bill')
      .reduce((s, m) => s + Number(m.billingAmount || 0), 0)

    const billedTotal = allItems
      .filter((m) => m.status === 'billed')
      .reduce((s, m) => s + Number(m.billingAmount || 0), 0)

    const activeStatus = statusFilter && statusFilter !== 'all' ? statusFilter : 'all'
    const items =
      activeStatus === 'all' ? allItems : allItems.filter((m) => m.status === activeStatus)

    return { items, projects, counts, readyToBillTotal, billedTotal, activeStatus }
  }

  /**
   * Creates a new project milestone.
   */
  async createMilestone(payload: {
    projectId: number
    title: string
    dueDate: string
    billingAmount: number
    isBillable: boolean
    notes?: string | null
  }): Promise<ProjectMilestone> {
    const count = await ProjectMilestone.query().count('* as total').first()
    const seq = Number(count?.$extras?.total || 0) + 1
    const year = DateTime.now().year
    const code = `MS-${year}-${String(seq).padStart(4, '0')}`

    return ProjectMilestone.create({
      projectId: payload.projectId,
      code,
      title: payload.title.trim(),
      dueDate: payload.dueDate || DateTime.now().toISODate() || '2026-01-01',
      billingAmount: Math.max(0, Number(payload.billingAmount) || 0),
      isBillable: payload.isBillable,
      status: 'planned',
      notes: payload.notes || null,
    })
  }

  /**
   * Transitions a milestone status (planned -> in_progress -> ready_to_bill -> billed).
   */
  async transitionMilestone(
    id: number,
    status: MilestoneStatus,
    approvedBy?: string | null
  ): Promise<ProjectMilestone> {
    const ms = await ProjectMilestone.findOrFail(id)
    ms.status = status
    if (status === 'ready_to_bill' || status === 'billed') {
      ms.completedDate = ms.completedDate || DateTime.now().toISODate() || '2026-01-01'
      if (approvedBy) ms.approvedBy = approvedBy
    }
    await ms.save()
    return ms
  }

  /**
   * RAID Log (Risks, Issues, Change Requests, Decisions) Workspace.
   */
  async getRisksWorkspace(typeFilter: string) {
    const allItems = await ProjectRisk.query()
      .preload('project')
      .preload('owner')
      .orderBy('id', 'desc')

    const projects = await Project.query().orderBy('name', 'asc')
    const employees = await HrEmployee.query().orderBy('name', 'asc')

    const counts = {
      all: allItems.length,
      risk: allItems.filter((r) => r.entryType === 'risk').length,
      issue: allItems.filter((r) => r.entryType === 'issue').length,
      change_request: allItems.filter((r) => r.entryType === 'change_request').length,
      decision: allItems.filter((r) => r.entryType === 'decision').length,
    }

    const openExposure = allItems
      .filter((r) => r.status !== 'closed')
      .reduce((s, r) => s + Number(r.financialImpact || 0), 0)

    const criticalCount = allItems.filter((r) => r.status !== 'closed' && r.score >= 12).length

    const activeType = typeFilter && typeFilter !== 'all' ? typeFilter : 'all'
    const items =
      activeType === 'all' ? allItems : allItems.filter((r) => r.entryType === activeType)

    return { items, projects, employees, counts, openExposure, criticalCount, activeType }
  }

  /**
   * Creates a new RAID log entry.
   */
  async createRisk(payload: {
    projectId: number
    ownerId?: number | null
    entryType: RaidEntryType
    title: string
    probability: number
    impact: number
    financialImpact: number
    mitigationPlan?: string | null
  }): Promise<ProjectRisk> {
    const count = await ProjectRisk.query().count('* as total').first()
    const seq = Number(count?.$extras?.total || 0) + 1
    const year = DateTime.now().year
    const prefixMap: Record<RaidEntryType, string> = {
      risk: 'RSK',
      issue: 'ISS',
      change_request: 'CHG',
      decision: 'DEC',
    }
    const prefix = prefixMap[payload.entryType] || 'RSK'
    const code = `${prefix}-${year}-${String(seq).padStart(4, '0')}`

    return ProjectRisk.create({
      projectId: payload.projectId,
      ownerId: payload.ownerId || null,
      code,
      entryType: payload.entryType || 'risk',
      title: payload.title.trim(),
      probability: Math.max(1, Math.min(5, Math.round(Number(payload.probability) || 3))),
      impact: Math.max(1, Math.min(5, Math.round(Number(payload.impact) || 3))),
      financialImpact: Math.max(0, Number(payload.financialImpact) || 0),
      status: 'open',
      mitigationPlan: payload.mitigationPlan || null,
    })
  }

  /**
   * Updates RAID entry status.
   */
  async updateRiskStatus(id: number, status: RaidStatus): Promise<ProjectRisk> {
    const risk = await ProjectRisk.findOrFail(id)
    risk.status = status
    await risk.save()
    return risk
  }
}

export const projectEnterpriseService = new ProjectEnterpriseService()
export default projectEnterpriseService
