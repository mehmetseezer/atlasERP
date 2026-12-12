import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import Project from '../models/project.ts'
import ProjectTask from '../models/project_task.ts'
import ProjectTaskDependency, { type DependencyType } from '../models/project_task_dependency.ts'
import ProjectBaseline from '../models/project_baseline.ts'
import ProjectProgram from '../models/project_program.ts'
import ProjectTemplate, { type WbsTemplateNode } from '../models/project_template.ts'
import ProjectResourceBooking from '../models/project_resource_booking.ts'
import ProjectActual from '../models/project_actual.ts'
import ProjectRisk from '../models/project_risk.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import {
  WbsCpmEngine,
  type CpmTaskInput,
  type CpmDependencyEdge,
} from '../domain/wbs_cpm_engine.ts'
import { ProjectLifecycleEngine } from '../domain/project_lifecycle_engine.ts'
import { ProjectAnalyticsEngine, type RiskMatrixItem } from '../domain/project_analytics_engine.ts'
import projectEnterpriseService from './project_enterprise_service.ts'

export class ProjectPlanningService {
  /**
   * 1. Unified WBS + Gantt + Critical Path Method (CPM) Workspace
   */
  async getPlanningWorkspace(selectedProjectId: number | null) {
    const [projects, employees] = await Promise.all([
      Project.query().orderBy('id', 'desc'),
      HrEmployee.query().where('status', '!=', 'inactive').orderBy('name', 'asc'),
    ])

    const activeProject =
      (selectedProjectId ? projects.find((p) => p.id === selectedProjectId) : null) ||
      projects[0] ||
      null

    if (!activeProject) {
      return {
        projects,
        employees,
        activeProject: null,
        schedule: {
          tasks: [],
          criticalPathIds: [],
          projectDurationDays: 0,
          hasCircularDependency: false,
        },
        dependencies: [],
        baselines: [],
      }
    }

    const [tasks, deps, baselines] = await Promise.all([
      ProjectTask.query()
        .where('project_id', activeProject.id)
        .preload('assignee')
        .orderBy('wbs_code', 'asc')
        .orderBy('id', 'asc'),
      ProjectTaskDependency.query()
        .where('project_id', activeProject.id)
        .preload('predecessor')
        .preload('successor')
        .orderBy('id', 'asc'),
      ProjectBaseline.query().where('project_id', activeProject.id).orderBy('id', 'desc').limit(10),
    ])

    const cpmInputs: CpmTaskInput[] = tasks.map((t, idx) => {
      let dur = Math.max(1, Math.ceil(Number(t.estimatedHours || 8) / 8))
      if (t.startDate && t.deadline) {
        const diff = Math.ceil((Date.parse(t.deadline) - Date.parse(t.startDate)) / 86400000) + 1
        if (Number.isFinite(diff) && diff > 0) dur = diff
      }
      return {
        id: t.id,
        parentTaskId: t.parentTaskId || null,
        wbsCode: t.wbsCode || `1.${idx + 1}`,
        title: t.title,
        roleName: t.roleName || 'Danışman',
        assigneeName: t.assignee ? t.assignee.name : 'Atanmamış',
        durationDays: t.isMilestone ? 0 : dur,
        estimatedHours: Number(t.estimatedHours || 0),
        spentHours: Number(t.spentHours || 0),
        unitCost: Number(t.unitCost || 650),
        progress: Number(
          t.progress || (t.stage === 'done' ? 100 : t.stage === 'in_progress' ? 50 : 0)
        ),
        stage: t.stage,
        isMilestone: Boolean(t.isMilestone),
        startDate: t.startDate,
        deadline: t.deadline,
      }
    })

    const edges: CpmDependencyEdge[] = deps.map((d) => ({
      id: d.id,
      predecessorId: d.predecessorTaskId,
      successorId: d.successorTaskId,
      type: d.dependencyType,
      lagDays: Number(d.lagDays || 0),
    }))

    const schedule = WbsCpmEngine.computeSchedule(cpmInputs, edges)

    return {
      projects,
      employees,
      activeProject,
      schedule,
      dependencies: deps,
      baselines,
    }
  }

  /**
   * Adds a task dependency after validating against circular loops (DFS).
   */
  async addDependency(payload: {
    projectId: number
    predecessorTaskId: number
    successorTaskId: number
    dependencyType: DependencyType
    lagDays: number
  }) {
    if (payload.predecessorTaskId === payload.successorTaskId) {
      throw new Error('Bir görev kendisine bağımlı olamaz.')
    }

    const existing = await ProjectTaskDependency.query().where('project_id', payload.projectId)
    const testEdges = [
      ...existing.map((e) => ({
        predecessorId: e.predecessorTaskId,
        successorId: e.successorTaskId,
      })),
      { predecessorId: payload.predecessorTaskId, successorId: payload.successorTaskId },
    ]

    if (WbsCpmEngine.hasCycle(testEdges)) {
      throw new Error(
        'Döngüsel bağımlılık tespit edildi! Bu bağlantı görev çizelgesinde sonsuz döngü oluşturuyor.'
      )
    }

    return ProjectTaskDependency.create({
      projectId: payload.projectId,
      predecessorTaskId: payload.predecessorTaskId,
      successorTaskId: payload.successorTaskId,
      dependencyType: ['FS', 'SS', 'FF', 'SF'].includes(payload.dependencyType)
        ? payload.dependencyType
        : 'FS',
      lagDays: Math.round(Number(payload.lagDays) || 0),
    })
  }

  async deleteDependency(id: number) {
    const dep = await ProjectTaskDependency.findOrFail(id)
    const projectId = dep.projectId
    await dep.delete()
    return projectId
  }

  /**
   * Captures a schedule & budget baseline snapshot for a project.
   */
  async captureBaseline(projectId: number, name: string, createdBy: string) {
    const project = await Project.findOrFail(projectId)
    const tasks = await ProjectTask.query().where('project_id', projectId)
    const plannedHours = tasks.reduce((s, t) => s + Number(t.estimatedHours || 0), 0)

    return ProjectBaseline.create({
      projectId,
      name: name.trim() || `Baseline ${DateTime.now().toISODate()}`,
      plannedBudget: Number(project.budget || 0),
      plannedHours: Number(plannedHours.toFixed(1)),
      baselineEndDate: project.deadline,
      snapshotJson: JSON.stringify(
        tasks.map((t) => ({
          id: t.id,
          wbsCode: t.wbsCode,
          title: t.title,
          estimatedHours: t.estimatedHours,
          deadline: t.deadline,
        }))
      ),
      createdBy,
    })
  }

  /**
   * 2. Programs & Project Templates Workspace
   */
  async getProgramsWorkspace(companyId: number) {
    const [programs, templates, projects, employees] = await Promise.all([
      ProjectProgram.query()
        .where('company_id', companyId || 1)
        .preload('sponsor')
        .orderBy('id', 'desc'),
      ProjectTemplate.query()
        .where('company_id', companyId || 1)
        .orderBy('id', 'desc'),
      Project.query().orderBy('id', 'desc'),
      HrEmployee.query().where('status', '!=', 'inactive').orderBy('name', 'asc'),
    ])

    const programStats = programs.map((prog) => {
      const linked = projects.filter((p) => p.programId === prog.id)
      const usedBudget = linked.reduce((s, p) => s + Number(p.budget || 0), 0)
      return {
        program: prog,
        projectCount: linked.length,
        usedBudget,
      }
    })

    return { programStats, templates, employees }
  }

  async createProgram(
    companyId: number,
    payload: {
      name: string
      sponsorId?: number | null
      budget: number
      startDate?: string | null
      endDate?: string | null
      description?: string | null
    }
  ) {
    const count = await ProjectProgram.query().count('* as total').first()
    const seq = Number(count?.$extras?.total || 0) + 1
    const code = `PGM-${DateTime.now().year}-${String(seq).padStart(3, '0')}`

    return ProjectProgram.create({
      companyId: companyId || 1,
      code,
      name: payload.name.trim(),
      sponsorId: payload.sponsorId || null,
      budget: Math.max(0, Number(payload.budget) || 0),
      status: 'active',
      startDate: payload.startDate || null,
      endDate: payload.endDate || null,
      description: payload.description || null,
    })
  }

  async createTemplate(
    companyId: number,
    payload: {
      name: string
      category: string
      defaultBillingType: string
      defaultBudget: number
      description?: string | null
      wbsLinesText?: string | null
    }
  ) {
    const count = await ProjectTemplate.query().count('* as total').first()
    const seq = Number(count?.$extras?.total || 0) + 1
    const code = `TPL-${String(seq).padStart(3, '0')}`

    const defaultNodes: WbsTemplateNode[] = payload.wbsLinesText
      ? payload.wbsLinesText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((title, idx) => ({
            wbsCode: `1.${idx + 1}`,
            title,
            roleName: 'Danışman',
            estimatedHours: 16,
          }))
      : [
          {
            wbsCode: '1.1',
            title: 'Kapsam & Gereksinim Analizi',
            roleName: 'İş Analisti',
            estimatedHours: 24,
          },
          {
            wbsCode: '1.2',
            title: 'Mimari Tasarım & Planlama',
            roleName: 'Çözüm Mimarı',
            estimatedHours: 32,
          },
          {
            wbsCode: '1.3',
            title: 'Geliştirme & Konfigürasyon',
            roleName: 'Kıdemli Geliştirici',
            estimatedHours: 64,
          },
          {
            wbsCode: '1.4',
            title: 'UAT Testleri & Canlı Geçiş',
            roleName: 'Proje Yöneticisi',
            estimatedHours: 16,
            isMilestone: true,
          },
        ]

    return ProjectTemplate.create({
      companyId: companyId || 1,
      code,
      name: payload.name.trim(),
      category: payload.category || 'customer',
      defaultBillingType: payload.defaultBillingType || 'time_and_material',
      defaultBudget: Math.max(0, Number(payload.defaultBudget) || 0),
      wbsTemplateJson: JSON.stringify(defaultNodes),
      description: payload.description || null,
      isActive: true,
    })
  }

  /**
   * Instantiates a live Project + full WBS tasks from a reusable Project Template.
   */
  async instantiateFromTemplate(templateId: number, projectName: string, companyId: number) {
    const tpl = await ProjectTemplate.findOrFail(templateId)
    const nodes = tpl.parsedWbsNodes

    return db.transaction(async (trx) => {
      const code = await generateSequence(Project, {
        prefix: 'PRJ-',
        year: true,
        padding: 3,
        column: 'code',
        client: trx,
      })

      const project = await Project.create(
        {
          companyId: companyId || 1,
          code,
          name: projectName.trim() || `${tpl.name} (${code})`,
          category: tpl.category,
          status: 'planned',
          lifecycleStage: 'planned',
          priority: 2,
          budget: Number(tpl.defaultBudget || 0),
          startDate: DateTime.now().toISODate() || '2026-01-01',
          deadline: DateTime.now().plus({ days: 60 }).toISODate() || '2026-03-01',
          description: tpl.description,
          tags: [tpl.code, tpl.category],
        },
        { client: trx }
      )

      let prevTaskId: number | null = null
      let offsetDays = 0
      for (const node of nodes) {
        const durDays = Math.max(1, Math.ceil((node.estimatedHours || 8) / 8))
        const start = DateTime.now().plus({ days: offsetDays }).toISODate()
        const end = DateTime.now()
          .plus({ days: offsetDays + durDays })
          .toISODate()
        offsetDays += durDays

        const task = await ProjectTask.create(
          {
            projectId: project.id,
            wbsCode: node.wbsCode,
            title: node.title,
            roleName: node.roleName || 'Danışman',
            stage: 'todo',
            priority: 2,
            estimatedHours: node.estimatedHours || 8,
            spentHours: 0,
            startDate: start,
            deadline: end,
            isMilestone: Boolean(node.isMilestone),
            isCompleted: false,
            billingType: 'chargeable',
          },
          { client: trx }
        )

        if (prevTaskId) {
          await ProjectTaskDependency.create(
            {
              projectId: project.id,
              predecessorTaskId: prevTaskId,
              successorTaskId: task.id,
              dependencyType: 'FS',
              lagDays: 0,
            },
            { client: trx }
          )
        }
        prevTaskId = task.id
      }

      return project
    })
  }

  /**
   * 3. Executive Analytics Workspace:
   *    - EVM S-Curve (6-month cumulative PV, EV, AC)
   *    - 6-Week Resource Capacity Heatmap
   *    - 5x5 Risk Matrix
   *    - Full Portfolio EVM (CPI, SPI, EAC, ETC, VAC)
   */
  async getExecutiveAnalyticsWorkspace(companyId: number) {
    const base = await projectEnterpriseService.getAnalyticsWorkspace(companyId)

    // 1. Build 6-month labels & real actuals for S-Curve
    const now = DateTime.now()
    const months: Array<{ ym: string; label: string; actualCost: number }> = []
    for (let i = 5; i >= 0; i--) {
      const dt = now.minus({ months: i })
      months.push({
        ym: dt.toFormat('yyyy-MM'),
        label: dt.setLocale('tr').toFormat('LLL yy'),
        actualCost: 0,
      })
    }

    const costActuals = await ProjectActual.query().where('transaction_type', 'cost')
    for (const act of costActuals) {
      const ym = String(act.transactionDate || '').slice(0, 7)
      const bucket = months.find((m) => m.ym === ym)
      if (bucket) bucket.actualCost += Number(act.amount || 0)
    }

    // If no actuals posted yet, distribute current EVM actual cost across latest month
    const sumBucket = months.reduce((s, m) => s + m.actualCost, 0)
    if (sumBucket === 0 && base.evm.summary.totalActualCost > 0) {
      months[months.length - 1].actualCost = base.evm.summary.totalActualCost
    }

    const sCurve = ProjectAnalyticsEngine.computeSCurve(
      base.evm.summary.totalBudget,
      base.evm.summary.totalEarnedValue,
      months
    )

    // 2. Build 6-week Resource Heatmap from real HR employees & bookings
    const startOfWeek = now.startOf('week')
    const weeks = Array.from({ length: 6 }, (_, i) => {
      const s = startOfWeek.plus({ weeks: i })
      const e = s.plus({ days: 6 })
      return {
        label: `H${s.weekNumber} (${s.toFormat('dd.MM')})`,
        startIso: s.toISODate() || '2026-01-01',
        endIso: e.toISODate() || '2026-01-07',
      }
    })

    const [employees, bookings, risks] = await Promise.all([
      HrEmployee.query()
        .where('status', '!=', 'inactive')
        .preload('department')
        .orderBy('name', 'asc')
        .limit(15),
      ProjectResourceBooking.query().whereNot('status', 'cancelled'),
      ProjectRisk.query().orderBy('id', 'desc'),
    ])

    const heatmap = ProjectAnalyticsEngine.computeResourceHeatmap(
      employees.map((e) => ({
        id: e.id,
        name: e.name,
        departmentName: e.department?.name || 'Genel',
      })),
      bookings.map((b) => ({
        employeeId: b.employeeId,
        startDate: b.startDate,
        endDate: b.endDate,
        allocatedHours: Number(b.allocatedHours || 0),
      })),
      weeks,
      Number(base.settings.weeklyCapacityHours || 40)
    )

    // 3. Build 5x5 Risk Matrix from real project_risks
    const riskItems: RiskMatrixItem[] = risks.map((r) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      probability: Number(r.probability || 3),
      impact: Number(r.impact || 3),
      score: r.score,
      status: r.status,
    }))
    const riskMatrix = ProjectAnalyticsEngine.computeRiskMatrix(riskItems)

    return {
      ...base,
      sCurve,
      weeks,
      heatmap,
      riskMatrix,
    }
  }

  /**
   * 4. Controlled Lifecycle Transition
   */
  async transitionLifecycle(projectId: number, targetStage: string) {
    const project = await Project.findOrFail(projectId)
    const current = project.lifecycleStage || 'draft'
    const check = ProjectLifecycleEngine.validateTransition(current, targetStage)
    if (!check.ok) {
      throw new Error(check.error)
    }
    project.lifecycleStage = targetStage
    if (targetStage === 'active') project.status = 'in_progress'
    else if (targetStage === 'completed' || targetStage === 'closed') project.status = 'completed'
    else if (targetStage === 'on_hold') project.status = 'on_hold'
    else if (targetStage === 'cancelled') project.status = 'cancelled'
    else if (targetStage === 'planned') project.status = 'planned'
    await project.save()
    return project
  }
}

export const projectPlanningService = new ProjectPlanningService()
export default projectPlanningService
