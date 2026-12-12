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
import ProjectComment from '../models/project_comment.ts'
import projectEnterpriseService from '../services/project_enterprise_service.ts'
import { ProjectAnalyticsEngine } from '../domain/project_analytics_engine.ts'
import {
  ProjectLifecycleEngine,
  LIFECYCLE_STAGE_META,
  type ProjectLifecycleStage,
} from '../domain/project_lifecycle_engine.ts'
import { buildCoreGanttData } from '../../../app/core/utils/gantt_builder.ts'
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

    // Universal Core Gantt Data (CRM-grade calendar columns, Today line, grouped bars, Excel export)
    const statusMeta: Record<string, { label: string; hex: string }> = {
      planned: { label: 'Planlandı', hex: '#0f6cbd' },
      in_progress: { label: 'Devam Ediyor', hex: '#4f46e5' },
      on_hold: { label: 'Beklemede', hex: '#d97706' },
      completed: { label: 'Tamamlandı', hex: '#107c10' },
    }
    const todayStr = new Date().toISOString().split('T')[0]
    const groupBudgets: Record<string, number> = {}
    for (const p of decoratedProjects as any[]) {
      const k = p.status || 'planned'
      groupBudgets[k] = (groupBudgets[k] || 0) + Number(p.budget || 0)
    }
    const groupSummaries: Record<string, string> = {}
    for (const [k, v] of Object.entries(groupBudgets)) {
      groupSummaries[k] = new Intl.NumberFormat('tr-TR', {
        style: 'currency',
        currency: 'TRY',
        maximumFractionDigits: 0,
      }).format(v)
    }
    const portfolioGantt = buildCoreGanttData(
      (decoratedProjects as any[]).map((p) => {
        const st = statusMeta[p.status] || statusMeta.planned
        const isOverdue = Boolean(p.deadline && p.deadline < todayStr && p.status !== 'completed')
        return {
          id: p.id,
          title: `${p.code} — ${p.name}`,
          subtitle: p.customer ? p.customer.name : 'İç Proje',
          href: `/project/${p.id}`,
          groupKey: p.status || 'planned',
          groupLabel: st.label,
          groupDotHex: st.hex,
          startDate: p.startDate,
          endDate: p.deadline,
          progressPercent: p.progressPercent,
          barLabel: new Intl.NumberFormat('tr-TR', {
            style: 'currency',
            currency: 'TRY',
            maximumFractionDigits: 0,
          }).format(Number(p.budget || 0)),
          ownerName: p.manager ? p.manager.name : 'Atanmamış',
          isOverdue,
        }
      }),
      {
        leftHeader: 'Proje / Müşteri',
        emptyMessage: 'Zaman çizelgesinde görüntülenecek proje bulunamadı.',
        groupSummaries,
      }
    )

    const fmtTry = (v: number) =>
      new Intl.NumberFormat('tr-TR', {
        style: 'currency',
        currency: 'TRY',
        maximumFractionDigits: 0,
      }).format(v || 0)
    const initialsOf = (name?: string | null) => {
      if (!name) return '?'
      const parts = name.trim().split(/\s+/).filter(Boolean)
      return parts.length === 1
        ? parts[0].slice(0, 2).toUpperCase()
        : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    }
    const kanbanColumns = (['planned', 'in_progress', 'on_hold', 'completed'] as const).map(
      (stKey) => {
        const meta = statusMeta[stKey]
        const colProjects = (decoratedProjects as any[]).filter(
          (p) => (p.status || 'planned') === stKey
        )
        const total = colProjects.reduce((s, p) => s + Number(p.budget || 0), 0)
        return {
          id: stKey,
          title: meta.label,
          dotHex: meta.hex,
          addHref: `/project/create`,
          totalLabel: fmtTry(total),
          isCurrency: true,
          metaLabel: `${colProjects.length} proje`,
          items: colProjects.map((p) => ({
            id: p.id,
            code: p.code,
            title: p.name,
            href: `/project/${p.id}`,
            subtitle: p.customer ? p.customer.name : 'İç Proje',
            subtitleIcon: 'ti ti-building',
            amount: Number(p.budget || 0),
            amountLabel: fmtTry(Number(p.budget || 0)),
            progressPercent: p.progressPercent,
            ownerName: p.manager ? p.manager.name : 'Atanmamış',
            initials: initialsOf(p.manager?.name),
            dateLabel: p.deadline || 'Tarih yok',
            isOverdue: Boolean(p.deadline && p.deadline < todayStr && p.status !== 'completed'),
            footerMeta: `${p.doneTasks}/${p.totalTasks} görev`,
          })),
        }
      }
    )

    return view.render('project::projects', {
      projects: decoratedProjects,
      portfolioGantt,
      kanbanColumns,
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
      comments,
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
      ProjectComment.query().where('project_id', projectId).orderBy('id', 'desc'),
      projectEnterpriseService.getOrCreateSettings(companyId),
    ])

    const currentLifecycle = (project.lifecycleStage || 'draft') as ProjectLifecycleStage
    const allowedTransitions = ProjectLifecycleEngine.getAllowedNextStages(currentLifecycle).map(
      (stage: ProjectLifecycleStage) => ({
        stage,
        label: LIFECYCLE_STAGE_META[stage]?.label || stage,
      })
    )

    // Universal Core Gantt Data for 360° Project Tasks tab (Grid · Board · Gantt)
    const stageMeta: Record<string, { label: string; hex: string }> = {
      todo: { label: 'Yapılacak', hex: '#0f6cbd' },
      in_progress: { label: 'Devam Ediyor', hex: '#4f46e5' },
      review: { label: 'İncelemede', hex: '#d97706' },
      done: { label: 'Tamamlandı', hex: '#107c10' },
    }
    const todayIsoShow = new Date().toISOString().split('T')[0]
    const taskGantt = buildCoreGanttData(
      project.tasks.map((t) => {
        const st = stageMeta[t.stage || 'todo'] || stageMeta.todo
        const isOverdue = Boolean(t.deadline && t.deadline < todayIsoShow && t.stage !== 'done')
        return {
          id: t.id,
          title: t.title,
          subtitle: t.wbsCode ? `WBS ${t.wbsCode}` : `Görev #${t.id}`,
          groupKey: t.stage || 'todo',
          groupLabel: st.label,
          groupDotHex: st.hex,
          startDate: t.startDate || project.startDate,
          endDate: t.deadline,
          progressPercent:
            t.stage === 'done' ? 100 : Number(t.progress || (t.stage === 'in_progress' ? 50 : 15)),
          barLabel: `${Number(t.estimatedHours || 0)} sa`,
          ownerName: t.assignee ? t.assignee.name : 'Atanmamış',
          isOverdue,
        }
      }),
      {
        leftHeader: 'WBS Görevi / Sorumlu',
        emptyMessage: 'Bu projede henüz görev bulunmuyor.',
      }
    )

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

    const taskInitials = (name?: string | null) => {
      if (!name) return '?'
      const parts = name.trim().split(/\s+/).filter(Boolean)
      return parts.length === 1
        ? parts[0].slice(0, 2).toUpperCase()
        : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    }
    const taskKanbanColumns = (['todo', 'in_progress', 'review', 'done'] as const).map((stKey) => {
      const meta = stageMeta[stKey]
      const colTasks = project.tasks.filter((t) => (t.stage || 'todo') === stKey)
      const totalHours = colTasks.reduce((s, t) => s + Number(t.estimatedHours || 0), 0)
      return {
        id: stKey,
        title: meta.label,
        dotHex: meta.hex,
        totalLabel: `${totalHours} saat`,
        isCurrency: false,
        metaLabel: `${colTasks.length} görev`,
        items: colTasks.map((t) => ({
          id: t.id,
          code: t.wbsCode || `#${t.id}`,
          title: t.title,
          subtitle: t.roleName || 'WBS Görevi',
          subtitleIcon: 'ti ti-checklist',
          amount: Number(t.estimatedHours || 0),
          amountLabel: `${Number(t.spentHours || 0)} / ${Number(t.estimatedHours || 0)} sa`,
          progressPercent: t.stage === 'done' ? 100 : Number(t.progress || 0),
          ownerName: t.assignee ? t.assignee.name : 'Atanmamış',
          initials: taskInitials(t.assignee?.name),
          dateLabel: t.deadline || 'Tarih yok',
          isOverdue: Boolean(t.deadline && t.deadline < todayIsoShow && t.stage !== 'done'),
        })),
      }
    })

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
      comments,
      allowedTransitions,
      taskGantt,
      taskKanbanColumns,
      estimatesSummary,
      evm: evmResult.rows[0],
      settings,
    })
  }

  /**
   * Kanban Drag & Drop hızlı proje durum güncellemesi
   */
  async updateStatus({ params, request, response, session }: HttpContext) {
    const project = await Project.findOrFail(Number(params.id))
    const nextStatus = String(request.input('status', '')).trim()
    if (!isProjectStatus(nextStatus)) {
      if (request.accepts(['json', 'html']) === 'json') {
        return response.badRequest({ ok: false, error: 'Geçersiz proje durumu.' })
      }
      session.flash('error', 'Geçersiz proje durumu.')
      return response.redirect().back()
    }
    project.status = nextStatus
    await project.save()
    await audit.log({
      action: 'Durum Değişikliği',
      module: 'project',
      entityType: 'project',
      entityId: project.id,
      summary: `Proje Kanban üzerinden taşındı: ${project.code} → ${nextStatus}`,
    })
    if (request.accepts(['json', 'html']) === 'json') {
      return response.ok({ ok: true, id: project.id, status: project.status })
    }
    session.flash('success', 'Proje durumu güncellendi.')
    return response.redirect().back()
  }

  /**
   * Projeye yorum / ilerleme notu ekle
   */
  async storeComment({ params, request, response, session, auth }: HttpContext) {
    const projectId = Number(params.id)
    const body = String(request.input('body') || '').trim()
    const category = String(request.input('category') || 'update').trim()
    if (!body) {
      session.flash('error', 'Yorum veya açıklama metni boş olamaz.')
      return response.redirect(`/project/${projectId}?tab=comments`)
    }

    const companyId = Number(session.get('active_company_id') || 1)
    const user = (auth as { user?: { id?: number; fullName?: string; email?: string } })?.user
    const authorName = user?.fullName || user?.email || 'Proje Üyesi'

    const comment = await ProjectComment.create({
      companyId,
      projectId,
      authorId: user?.id || null,
      authorName,
      category: ['update', 'decision', 'blocker', 'note'].includes(category) ? category : 'update',
      body,
    })

    await audit.log({
      action: 'Yorum Eklendi',
      module: 'project',
      entityType: 'project_comment',
      entityId: comment.id,
      summary: `Proje #${projectId} için ${authorName} not paylaştı`,
    })

    session.flash('success', 'Proje notu yayınlandı.')
    return response.redirect(`/project/${projectId}?tab=comments`)
  }

  /**
   * Proje yorumunu sil
   */
  async destroyComment({ params, response, session }: HttpContext) {
    const comment = await ProjectComment.findOrFail(Number(params.commentId))
    const projectId = comment.projectId
    await comment.delete()
    session.flash('success', 'Yorum silindi.')
    return response.redirect(`/project/${projectId}?tab=comments`)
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
