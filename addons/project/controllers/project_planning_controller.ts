import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import projectPlanningService from '../services/project_planning_service.ts'
import type { DependencyType } from '../models/project_task_dependency.ts'
import { buildCoreGanttData } from '../../../app/core/utils/gantt_builder.ts'

export default class ProjectPlanningController {
  /**
   * Unified WBS Tree + Interactive Gantt + Critical Path Network Diagram
   */
  async planning({ view, request }: HttpContext) {
    const pidRaw = request.input('project_id')
    const pid = pidRaw ? Number(pidRaw) : null
    const data = await projectPlanningService.getPlanningWorkspace(
      Number.isFinite(pid) && pid ? pid : null
    )

    const baseDate = data.activeProject?.startDate || new Date().toISOString().split('T')[0]
    const baseMs = Date.parse(baseDate)
    const dayMs = 86_400_000
    const planningGantt = buildCoreGanttData(
      (data.schedule?.tasks || []).map((t: any) => {
        const sIso = new Date(baseMs + Number(t.earlyStart || 0) * dayMs)
          .toISOString()
          .split('T')[0]
        const eIso = new Date(
          baseMs + Math.max(Number(t.earlyStart || 0) + 1, Number(t.earlyFinish || 1)) * dayMs
        )
          .toISOString()
          .split('T')[0]
        const grpKey = t.isCritical ? 'critical' : t.stage === 'done' ? 'done' : 'planned'
        return {
          id: t.id,
          title: `${t.wbsCode || '#'} · ${t.title}`,
          subtitle: `ES:${t.earlyStart} → EF:${t.earlyFinish} · Bolluk: ${t.totalFloat}g`,
          groupKey: grpKey,
          groupLabel:
            grpKey === 'critical'
              ? 'Kritik Yol (Float = 0g)'
              : grpKey === 'done'
                ? 'Tamamlanan Görevler'
                : 'Planlı Görevler',
          groupDotHex:
            grpKey === 'critical' ? '#c50f1f' : grpKey === 'done' ? '#107c10' : '#0f6cbd',
          startDate: sIso,
          endDate: eIso,
          progressPercent: t.stage === 'done' ? 100 : Number(t.progress || 30),
          barLabel: `${t.durationDays}g · Float ${t.totalFloat}g`,
          barColor: t.isCritical ? '#c50f1f' : t.stage === 'done' ? '#107c10' : '#0f6cbd',
          ownerName: t.assigneeName || 'Atanmamış',
          isOverdue: false,
        }
      }),
      {
        leftHeader: 'WBS · Görev · CPM',
        emptyMessage: 'Bu proje için henüz WBS görevi bulunmuyor.',
      }
    )

    return view.render('project::planning', { ...data, planningGantt })
  }

  async storeDependency({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const predecessorTaskId = Number(request.input('predecessor_task_id'))
    const successorTaskId = Number(request.input('successor_task_id'))
    const dependencyType = String(request.input('dependency_type', 'FS')) as DependencyType
    const lagDays = Number(request.input('lag_days', 0))

    try {
      await projectPlanningService.addDependency({
        projectId,
        predecessorTaskId,
        successorTaskId,
        dependencyType,
        lagDays,
      })
      session.flash('success', 'Görev bağımlılığı eklendi ve Kritik Yol (CPM) yeniden hesaplandı.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Bağımlılık eklenemedi.')
    }
    return response.redirect(`/project/planning?project_id=${projectId}`)
  }

  async destroyDependency({ params, response, session }: HttpContext) {
    const projectId = await projectPlanningService.deleteDependency(Number(params.id))
    session.flash('success', 'Görev bağımlılığı kaldırıldı.')
    return response.redirect(`/project/planning?project_id=${projectId}`)
  }

  async storeBaseline({ request, response, session, auth }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const name = String(request.input('name', '')).trim()
    const user = (auth as { user?: { fullName?: string; email?: string } })?.user
    const createdBy = user?.fullName || user?.email || 'Proje Yöneticisi'

    const bl = await projectPlanningService.captureBaseline(projectId, name, createdBy)
    await audit.log({
      module: 'project',
      action: 'Proje Baseline Alındı',
      summary: `${bl.name} (Bütçe: ₺${bl.plannedBudget}, Plan: ${bl.plannedHours} sa)`,
      entityType: 'project_baseline',
      entityId: bl.id,
    })

    session.flash('success', `"${bl.name}" baseline anlık görüntüsü kaydedildi.`)
    return response.redirect(`/project/planning?project_id=${projectId}`)
  }

  /**
   * Programs & Project Templates Hub
   */
  async programs({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const data = await projectPlanningService.getProgramsWorkspace(companyId)
    return view.render('project::programs', data)
  }

  async storeProgram({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Program adı zorunludur.')
      return response.redirect('/project/programs')
    }
    const prog = await projectPlanningService.createProgram(companyId, {
      name,
      sponsorId: request.input('sponsor_id') ? Number(request.input('sponsor_id')) : null,
      budget: Number(request.input('budget', 0)),
      startDate: String(request.input('start_date', '')).trim() || null,
      endDate: String(request.input('end_date', '')).trim() || null,
      description: String(request.input('description', '')).trim() || null,
    })
    session.flash('success', `${prog.code} programı oluşturuldu.`)
    return response.redirect('/project/programs')
  }

  async storeTemplate({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Şablon adı zorunludur.')
      return response.redirect('/project/programs')
    }
    const tpl = await projectPlanningService.createTemplate(companyId, {
      name,
      category: String(request.input('category', 'customer')),
      defaultBillingType: String(request.input('default_billing_type', 'time_and_material')),
      defaultBudget: Number(request.input('default_budget', 0)),
      description: String(request.input('description', '')).trim() || null,
      wbsLinesText: String(request.input('wbs_lines_text', '')).trim() || null,
    })
    session.flash('success', `${tpl.code} proje şablonu oluşturuldu.`)
    return response.redirect('/project/programs')
  }

  async instantiateTemplate({ params, request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const projectName = String(request.input('project_name', '')).trim()
    const project = await projectPlanningService.instantiateFromTemplate(
      Number(params.id),
      projectName,
      companyId
    )
    session.flash(
      'success',
      `${project.code} projesi şablondan WBS görevleriyle birlikte oluşturuldu.`
    )
    return response.redirect(`/project/planning?project_id=${project.id}`)
  }

  /**
   * Executive Analytics (S-Curve + Resource Heatmap + 5x5 Risk Matrix + Portfolio EVM)
   */
  async analytics({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const data = await projectPlanningService.getExecutiveAnalyticsWorkspace(companyId)
    return view.render('project::analytics', data)
  }

  /**
   * Controlled Lifecycle Transition
   */
  async transitionLifecycle({ params, request, response, session }: HttpContext) {
    const projectId = Number(params.id)
    const targetStage = String(request.input('lifecycle_stage', ''))
    try {
      const project = await projectPlanningService.transitionLifecycle(projectId, targetStage)
      await audit.log({
        module: 'project',
        action: 'Yaşam Döngüsü Geçişi',
        summary: `${project.code} -> ${project.lifecycleStage}`,
        entityType: 'project',
        entityId: project.id,
      })
      session.flash('success', `Proje yaşam döngüsü "${targetStage}" aşamasına güncellendi.`)
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Geçiş yapılamadı.')
    }
    return response.redirect().back()
  }

  /**
   * REST JSON API: GET /project/api/projects/:id/wbs
   */
  async apiProjectWbs({ params, response }: HttpContext) {
    const data = await projectPlanningService.getPlanningWorkspace(Number(params.id))
    return response.json({
      project: data.activeProject
        ? {
            id: data.activeProject.id,
            code: data.activeProject.code,
            name: data.activeProject.name,
          }
        : null,
      schedule: data.schedule,
      baselinesCount: data.baselines.length,
    })
  }

  /**
   * REST JSON API: GET /project/api/analytics
   */
  async apiPortfolioAnalytics({ session, response }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const data = await projectPlanningService.getExecutiveAnalyticsWorkspace(companyId)
    return response.json({
      evmSummary: data.evm.summary,
      sCurve: data.sCurve,
      resourceSummary: data.utilization.summary,
      openRiskCount: data.openRiskCount,
    })
  }
}
