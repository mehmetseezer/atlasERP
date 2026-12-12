import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Project from '../models/project.ts'
import ProjectMilestone from '../models/project_milestone.ts'
import ProjectRisk from '../models/project_risk.ts'
import ProjectResourceBooking from '../models/project_resource_booking.ts'
import ProjectActual from '../models/project_actual.ts'
import ProjectContract from '../models/project_contract.ts'
import ProjectQuote from '../models/project_quote.ts'
import ProjectMaterialUsage from '../models/project_material_usage.ts'
import ProjectSubcontract from '../models/project_subcontract.ts'
import ProjectResourceRequest from '../models/project_resource_request.ts'
import projectEnterpriseService from '../services/project_enterprise_service.ts'
import { ProjectAnalyticsEngine } from '../domain/project_analytics_engine.ts'
import {
  ProjectLifecycleEngine,
  LIFECYCLE_STAGE_META,
  type ProjectLifecycleStage,
} from '../domain/project_lifecycle_engine.ts'
import Contact from '../../contacts/models/contact.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { isProjectStatus, DEFAULT_PROJECT_CONFIG } from '../constants.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export default class ProjectController {
  /**
   * Projeler Listesi & Genel İstatistikler
   */
  async index({ request, view }: HttpContext) {
    const statusFilter = request.input('status')
    const priorityFilter = request.input('priority')
    const searchQuery = (request.input('q') || '').trim()

    let query = Project.query()
      .preload('customer')
      .preload('manager')
      .preload('tasks')
      .orderBy('id', 'desc')

    if (statusFilter && statusFilter !== 'all' && isProjectStatus(statusFilter)) {
      query = query.where('status', statusFilter)
    }

    if (priorityFilter && priorityFilter !== 'all' && !Number.isNaN(Number(priorityFilter))) {
      query = query.where('priority', Number(priorityFilter))
    }

    if (searchQuery) {
      query = query.where((q) => {
        q.whereILike('name', `%${searchQuery}%`)
          .orWhereILike('code', `%${searchQuery}%`)
          .orWhereILike('description', `%${searchQuery}%`)
      })
    }

    const [projects, allProjects] = await Promise.all([
      query,
      (!statusFilter || statusFilter === 'all') &&
      (!priorityFilter || priorityFilter === 'all') &&
      !searchQuery
        ? null
        : Project.query().preload('tasks'),
    ])

    const statsSource = allProjects || projects
    const stats = {
      total: statsSource.length,
      inProgress: statsSource.filter((p) => p.status === 'in_progress').length,
      completed: statsSource.filter((p) => p.status === 'completed').length,
      totalBudget: statsSource.reduce((sum, p) => sum + (Number(p.budget) || 0), 0),
    }

    // Tamamlanma yüzdesi hesapla
    const decoratedProjects = projects.map((p) => {
      const totalTasks = p.tasks ? p.tasks.length : 0
      const doneTasks = p.tasks
        ? p.tasks.filter((t) => t.stage === 'done' || t.isCompleted).length
        : 0
      const progressPercent =
        totalTasks > 0
          ? Math.round((doneTasks / totalTasks) * 100)
          : p.status === 'completed'
            ? 100
            : 0

      return {
        ...p.toJSON(),
        customer: p.customer ? p.customer.toJSON() : null,
        manager: p.manager ? p.manager.toJSON() : null,
        totalTasks,
        doneTasks,
        progressPercent,
      }
    })

    // Portfolio Gantt Timeline Matrix (Dynamics 365 Multi-View: Liste · Pano · Gantt)
    const todayIso = new Date().toISOString().split('T')[0]
    const parseMs = (d: string | null | undefined, fallbackMs: number) => {
      if (!d) return fallbackMs
      const ms = Date.parse(d)
      return Number.isNaN(ms) ? fallbackMs : ms
    }
    const nowMs = Date.parse(todayIso)
    const rawBars = decoratedProjects.map((p: any) => {
      const startMs = parseMs(p.startDate, nowMs)
      const endMs = Math.max(startMs + 14 * 86400000, parseMs(p.deadline, startMs + 30 * 86400000))
      return { ...p, startMs, endMs }
    })
    const minMs = rawBars.length > 0 ? Math.min(...rawBars.map((b) => b.startMs)) : nowMs
    const maxMs =
      rawBars.length > 0 ? Math.max(...rawBars.map((b) => b.endMs)) : nowMs + 60 * 86400000
    const spanMs = Math.max(14 * 86400000, maxMs - minMs)
    const ganttProjects = rawBars.map((b) => {
      const leftPct = Math.max(0, Math.min(95, ((b.startMs - minMs) / spanMs) * 100))
      const widthPct = Math.max(6, Math.min(100 - leftPct, ((b.endMs - b.startMs) / spanMs) * 100))
      return {
        ...b,
        ganttLeftPct: Number(leftPct.toFixed(1)),
        ganttWidthPct: Number(widthPct.toFixed(1)),
      }
    })
    const ganttMinLabel = new Date(minMs).toISOString().split('T')[0]
    const ganttMaxLabel = new Date(maxMs).toISOString().split('T')[0]

    return view.render('project::projects', {
      projects: decoratedProjects,
      ganttProjects,
      ganttMinLabel,
      ganttMaxLabel,
      stats,
      statusFilter: statusFilter || 'all',
      priorityFilter: priorityFilter || 'all',
      searchQuery,
    })
  }

  /**
   * Yeni Proje Formu
   */
  async create({ view }: HttpContext) {
    const contacts = await Contact.query()
      .where('is_customer', true)
      .orWhere('is_supplier', false)
      .orderBy('name', 'asc')
    const employees = await HrEmployee.query().where('status', 'active').orderBy('name', 'asc')

    // Otomatik Proje Kodu Üret
    const autoCode = await generateSequence(Project, {
      prefix: DEFAULT_PROJECT_CONFIG.projectCodePrefix,
      year: true,
      padding: 3,
      column: 'code',
    })

    return view.render('project::form', {
      project: null,
      contacts,
      employees,
      autoCode,
    })
  }

  /**
   * Proje Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const data = request.only([
      'name',
      'code',
      'contact_id',
      'manager_id',
      'status',
      'priority',
      'budget',
      'start_date',
      'deadline',
      'description',
    ])

    const name = (data.name || '').trim()
    if (!name) {
      session.flash('error', 'Proje adı zorunludur.')
      return response.redirect().back()
    }

    const tagsInput = request.input('tags')
    const tags =
      typeof tagsInput === 'string'
        ? tagsInput
            .split(',')
            .map((t: string) => t.trim())
            .filter(Boolean)
        : Array.isArray(tagsInput)
          ? tagsInput
          : []

    const project = await db.transaction(async (trx) => {
      const code =
        data.code?.trim() ||
        (await generateSequence(Project, {
          prefix: DEFAULT_PROJECT_CONFIG.projectCodePrefix,
          year: true,
          padding: 3,
          column: 'code',
          client: trx,
        }))

      return await Project.create(
        {
          name,
          code,
          contactId:
            data.contact_id && !Number.isNaN(Number(data.contact_id))
              ? Number(data.contact_id)
              : null,
          managerId:
            data.manager_id && !Number.isNaN(Number(data.manager_id))
              ? Number(data.manager_id)
              : null,
          status: isProjectStatus(data.status) ? data.status : 'planned',
          priority: data.priority ? Number(data.priority) : DEFAULT_PROJECT_CONFIG.defaultPriority,
          budget: Math.max(0, Number(data.budget) || 0),
          startDate: data.start_date || null,
          deadline: data.deadline || null,
          description: (data.description || '').trim() || null,
          tags,
        },
        { client: trx }
      )
    })

    await audit.log({
      action: 'Oluşturuldu',
      module: 'project',
      entityType: 'project',
      entityId: project.id,
      summary: `Yeni Proje Oluşturuldu: ${project.code} - ${project.name}`,
    })

    session.flash('success', `${project.name} projesi başarıyla açıldı.`)
    return response.redirect(`/project/${project.id}`)
  }

  /**
   * Proje Detay & Görev Panosu
   */
  async show({ params, view, response, session }: HttpContext) {
    const projectId = Number(params.id)
    if (!projectId || Number.isNaN(projectId) || projectId <= 0) {
      session.flash('error', 'Geçersiz proje ID.')
      return response.redirect('/project')
    }

    const project = await Project.query()
      .where('id', projectId)
      .preload('customer')
      .preload('manager')
      .preload('tasks', (tQuery) => {
        tQuery.preload('assignee').orderBy('id', 'desc')
      })
      .preload('timesheets', (tsQuery) => {
        tsQuery.preload('employee').preload('task').orderBy('date', 'desc').orderBy('id', 'desc')
      })
      .first()

    if (!project) {
      session.flash('error', 'Proje bulunamadı.')
      return response.redirect('/project')
    }

    const totalTasks = project.tasks.length
    const doneTasks = project.tasks.filter((t) => t.stage === 'done' || t.isCompleted).length
    const progressPercent =
      totalTasks > 0
        ? Math.round((doneTasks / totalTasks) * 100)
        : project.status === 'completed'
          ? 100
          : 0

    const timesheetSpentHours = project.timesheets
      ? project.timesheets.reduce((sum, ts) => sum + (Number(ts.hours) || 0), 0)
      : 0
    const taskSpentHours = project.tasks.reduce((sum, t) => sum + (Number(t.spentHours) || 0), 0)
    const totalSpentHours = Math.max(timesheetSpentHours, taskSpentHours)
    const totalEstimatedHours = project.tasks.reduce(
      (sum, t) => sum + (Number(t.estimatedHours) || 0),
      0
    )

    const companyId = Number(session.get('active_company_id') || 1)
    const [
      employees,
      milestones,
      risks,
      bookings,
      actuals,
      contracts,
      quotes,
      materials,
      subcontracts,
      resourceRequests,
      settings,
    ] = await Promise.all([
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
      ProjectMilestone.query().where('project_id', projectId).orderBy('due_date', 'asc'),
      ProjectRisk.query().where('project_id', projectId).preload('owner').orderBy('id', 'desc'),
      ProjectResourceBooking.query()
        .where('project_id', projectId)
        .preload('employee')
        .orderBy('start_date', 'asc'),
      ProjectActual.query()
        .where('project_id', projectId)
        .preload('employee')
        .orderBy('transaction_date', 'desc'),
      ProjectContract.query()
        .where('project_id', projectId)
        .preload('customer')
        .orderBy('id', 'desc'),
      ProjectQuote.query().where('project_id', projectId).preload('customer').orderBy('id', 'desc'),
      ProjectMaterialUsage.query()
        .where('project_id', projectId)
        .preload('employee')
        .orderBy('usage_date', 'desc'),
      ProjectSubcontract.query()
        .where('project_id', projectId)
        .preload('vendor')
        .orderBy('id', 'desc'),
      ProjectResourceRequest.query()
        .where('project_id', projectId)
        .preload('assignedEmployee')
        .orderBy('id', 'desc'),
      projectEnterpriseService.getOrCreateSettings(companyId),
    ])

    const currentLifecycle = (project.lifecycleStage || 'draft') as ProjectLifecycleStage
    const allowedTransitions = ProjectLifecycleEngine.getAllowedNextStages(currentLifecycle).map(
      (stage: ProjectLifecycleStage) => ({
        stage,
        label: LIFECYCLE_STAGE_META[stage]?.label || stage,
      })
    )

    // Task-level Gantt metrics for the 360° Tasks tab (Grid / Kanban / Gantt switcher)
    const baseMs = Date.parse(project.startDate || new Date().toISOString().split('T')[0])
    const taskRaw = project.tasks.map((t, idx) => {
      const sMs = t.startDate ? Date.parse(t.startDate) : baseMs + idx * 5 * 86400000
      const estDays = Math.max(3, Math.ceil(Number(t.estimatedHours || 24) / 8))
      const eMs = t.deadline
        ? Math.max(sMs + 2 * 86400000, Date.parse(t.deadline))
        : sMs + estDays * 86400000
      return { task: t, sMs, eMs }
    })
    const tMin = taskRaw.length > 0 ? Math.min(...taskRaw.map((r) => r.sMs)) : baseMs
    const tMax =
      taskRaw.length > 0 ? Math.max(...taskRaw.map((r) => r.eMs)) : baseMs + 30 * 86400000
    const tSpan = Math.max(7 * 86400000, tMax - tMin)
    const taskGanttRows = taskRaw.map((r) => {
      const leftPct = Math.max(0, Math.min(92, ((r.sMs - tMin) / tSpan) * 100))
      const widthPct = Math.max(8, Math.min(100 - leftPct, ((r.eMs - r.sMs) / tSpan) * 100))
      return {
        id: r.task.id,
        title: r.task.title,
        stage: r.task.stage,
        assignee: r.task.assignee ? r.task.assignee.name : 'Atanmamış',
        estimatedHours: Number(r.task.estimatedHours || 0),
        spentHours: Number(r.task.spentHours || 0),
        startDate: r.task.startDate || new Date(r.sMs).toISOString().split('T')[0],
        dueDate: r.task.deadline || new Date(r.eMs).toISOString().split('T')[0],
        leftPct: Number(leftPct.toFixed(1)),
        widthPct: Number(widthPct.toFixed(1)),
      }
    })

    const estimatedLaborCost =
      totalEstimatedHours * Number(settings.defaultHourlyRate || 1250) * 0.65
    const estimatedLaborSales = totalEstimatedHours * Number(settings.defaultHourlyRate || 1250)
    const materialCostTotal = materials.reduce((s, m) => s + Number(m.totalCost || 0), 0)
    const materialSalesTotal = materials.reduce((s, m) => s + Number(m.totalSales || 0), 0)
    const estimatesSummary = {
      laborCost: estimatedLaborCost,
      laborSales: estimatedLaborSales,
      materialCost: materialCostTotal,
      materialSales: materialSalesTotal,
      totalCost: estimatedLaborCost + materialCostTotal,
      totalSales: estimatedLaborSales + materialSalesTotal,
      marginPct:
        estimatedLaborSales + materialSalesTotal > 0
          ? Number(
              (
                ((estimatedLaborSales +
                  materialSalesTotal -
                  (estimatedLaborCost + materialCostTotal)) /
                  (estimatedLaborSales + materialSalesTotal)) *
                100
              ).toFixed(1)
            )
          : 0,
    }

    const billedMilestonesAmount = milestones
      .filter((m) => m.status === 'billed')
      .reduce((s, m) => s + Number(m.billingAmount || 0), 0)

    const evmResult = ProjectAnalyticsEngine.computePortfolioEvm(
      [
        {
          id: project.id,
          code: project.code,
          name: project.name,
          status: project.status,
          budget: Number(project.budget || 0),
          startDate: project.startDate,
          deadline: project.deadline,
          progressPct: progressPercent,
          loggedHours: totalSpentHours,
          estimatedHours: totalEstimatedHours,
          openRiskCount: risks.filter((r) => r.status !== 'closed').length,
          billedMilestonesAmount,
        },
      ],
      Number(settings.defaultHourlyRate || 1250),
      Number(settings.budgetWarningThresholdPct || 85),
      new Date().toISOString().split('T')[0]
    )

    return view.render('project::show', {
      project,
      totalTasks,
      doneTasks,
      progressPercent,
      totalSpentHours,
      totalEstimatedHours,
      employees,
      milestones,
      risks,
      bookings,
      actuals,
      contracts,
      quotes,
      materials,
      subcontracts,
      resourceRequests,
      allowedTransitions,
      taskGanttRows,
      estimatesSummary,
      evm: evmResult.rows[0],
      settings,
    })
  }

  /**
   * Proje Düzenleme Formu
   */
  async edit({ params, view, response, session }: HttpContext) {
    const projectId = Number(params.id)
    if (!projectId || Number.isNaN(projectId) || projectId <= 0) {
      session.flash('error', 'Geçersiz proje ID.')
      return response.redirect('/project')
    }

    const project = await Project.find(projectId)
    if (!project) {
      session.flash('error', 'Proje bulunamadı.')
      return response.redirect('/project')
    }

    const contacts = await Contact.query().orderBy('name', 'asc')
    const employees = await HrEmployee.query().where('status', 'active').orderBy('name', 'asc')

    return view.render('project::form', {
      project,
      contacts,
      employees,
      autoCode: project.code,
    })
  }

  /**
   * Proje Güncelle
   */
  async update({ params, request, response, session }: HttpContext) {
    const projectId = Number(params.id)
    if (!projectId || Number.isNaN(projectId) || projectId <= 0) {
      session.flash('error', 'Geçersiz proje ID.')
      return response.redirect('/project')
    }

    const project = await Project.find(projectId)
    if (!project) {
      session.flash('error', 'Proje bulunamadı.')
      return response.redirect('/project')
    }

    const data = request.only([
      'name',
      'code',
      'contact_id',
      'manager_id',
      'status',
      'priority',
      'budget',
      'start_date',
      'deadline',
      'description',
    ])

    const name = (data.name || '').trim()
    if (!name) {
      session.flash('error', 'Proje adı boş olamaz.')
      return response.redirect().back()
    }

    const tagsInput = request.input('tags')
    const tags =
      typeof tagsInput === 'string'
        ? tagsInput
            .split(',')
            .map((t: string) => t.trim())
            .filter(Boolean)
        : Array.isArray(tagsInput)
          ? tagsInput
          : []

    project.name = name
    project.code = (data.code || project.code).trim()
    project.contactId =
      data.contact_id && !Number.isNaN(Number(data.contact_id)) ? Number(data.contact_id) : null
    project.managerId =
      data.manager_id && !Number.isNaN(Number(data.manager_id)) ? Number(data.manager_id) : null
    if (isProjectStatus(data.status)) {
      project.status = data.status
    }
    project.priority = data.priority ? Number(data.priority) : project.priority
    project.budget = Math.max(0, Number(data.budget) || 0)
    project.startDate = data.start_date || null
    project.deadline = data.deadline || null
    project.description = (data.description || '').trim() || null
    project.tags = tags

    await project.save()

    await audit.log({
      action: 'Güncellendi',
      module: 'project',
      entityType: 'project',
      entityId: project.id,
      summary: `Proje Güncellendi: ${project.code} - ${project.name}`,
    })

    session.flash('success', `${project.name} projesi güncellendi.`)
    return response.redirect(`/project/${project.id}`)
  }

  /**
   * Proje Sil + İlişkisel Veri Bütünlüğü Kalkanı + Otomatik Audit Log
   */
  async destroy({ params, response, session }: HttpContext) {
    const projectId = Number(params.id)
    if (!projectId || Number.isNaN(projectId) || projectId <= 0) {
      session.flash('error', 'Geçersiz proje ID.')
      return response.redirect('/project')
    }

    const project = await Project.find(projectId)
    if (!project) {
      session.flash('error', 'Silinecek proje bulunamadı.')
      return response.redirect('/project')
    }

    // 🛡️ Bütünlük Kalkanı: Bu projeye bağlı görev veya zaman kaydı var mı?
    const [tasksCount, timesheetsCount] = await Promise.all([
      db.from('project_tasks').where('project_id', project.id).count('* as total'),
      db.from('project_timesheets').where('project_id', project.id).count('* as total'),
    ])

    const totalRelations =
      Number(tasksCount[0]?.total ?? 0) + Number(timesheetsCount[0]?.total ?? 0)

    if (totalRelations > 0) {
      session.flash(
        'error',
        `"${project.name}" projesine ait kayıtlı görev veya zaman çizelgesi (efor) kayıtları bulunduğu için bu proje silinemez.`
      )
      return response.redirect('/project')
    }

    const name = project.name
    await project.delete()

    await audit.log({
      action: 'Silindi',
      module: 'project',
      entityType: 'project',
      entityId: projectId,
      summary: `Proje Silindi: ${name}`,
    })

    session.flash('success', `${name} projesi silindi.`)
    return response.redirect('/project')
  }
}
