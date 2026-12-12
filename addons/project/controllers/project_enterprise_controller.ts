import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import projectEnterpriseService from '../services/project_enterprise_service.ts'
import type { MilestoneStatus } from '../models/project_milestone.ts'
import type { RaidEntryType, RaidStatus } from '../models/project_risk.ts'

export default class ProjectEnterpriseController {
  /**
   * Portfolio EVM (CPI/SPI) & Resource Utilization Analytics
   */
  async analytics({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const data = await projectEnterpriseService.getAnalyticsWorkspace(companyId)
    return view.render('project::analytics', data)
  }

  /**
   * Milestones & Fixed-Price Billing Hub
   */
  async milestones({ view, request }: HttpContext) {
    const status = request.input('status', 'all')
    const data = await projectEnterpriseService.getMilestonesWorkspace(status)
    return view.render('project::milestones', data)
  }

  /**
   * Creates a new project milestone
   */
  async storeMilestone({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const title = String(request.input('title', '')).trim()
    const dueDate = String(request.input('due_date', '')).trim()
    const billingAmount = Number(request.input('billing_amount', 0))
    const isBillable = Boolean(request.input('is_billable'))
    const notes = String(request.input('notes', '')).trim() || null

    if (!projectId || !title) {
      session.flash('error', 'Proje ve kilometre taşı başlığı zorunludur.')
      return response.redirect('/project/milestones')
    }

    const ms = await projectEnterpriseService.createMilestone({
      projectId,
      title,
      dueDate,
      billingAmount,
      isBillable,
      notes,
    })

    await audit.log({
      module: 'project',
      action: 'Kilometre Taşı Oluşturuldu',
      summary: `${ms.code} — ${ms.title} eklendi.`,
      entityType: 'project_milestone',
      entityId: ms.id,
    })

    session.flash('success', `${ms.code} numaralı kilometre taşı oluşturuldu.`)
    return response.redirect('/project/milestones')
  }

  /**
   * Transitions a milestone status
   */
  async updateMilestoneStatus({ params, request, response, session, auth }: HttpContext) {
    const id = Number(params.id)
    const status = String(request.input('status', '')) as MilestoneStatus
    if (!['planned', 'in_progress', 'ready_to_bill', 'billed'].includes(status)) {
      session.flash('error', 'Geçersiz kilometre taşı durumu.')
      return response.redirect('/project/milestones')
    }

    const user = (auth as { user?: { fullName?: string; email?: string } })?.user
    const approvedBy = user?.fullName || user?.email || 'Proje Yöneticisi'

    const ms = await projectEnterpriseService.transitionMilestone(id, status, approvedBy)

    await audit.log({
      module: 'project',
      action: 'Kilometre Taşı Güncellendi',
      summary: `${ms.code} durumu "${ms.statusMeta.label}" olarak güncellendi.`,
      entityType: 'project_milestone',
      entityId: ms.id,
    })

    session.flash('success', `${ms.code}: ${ms.statusMeta.label}.`)
    return response.redirect('/project/milestones')
  }

  /**
   * RAID Log (Risks, Issues, Change Requests, Decisions)
   */
  async risks({ view, request }: HttpContext) {
    const type = request.input('type', 'all')
    const data = await projectEnterpriseService.getRisksWorkspace(type)
    return view.render('project::risks', data)
  }

  /**
   * Creates a new RAID entry
   */
  async storeRisk({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const ownerIdRaw = request.input('owner_id')
    const ownerId = ownerIdRaw ? Number(ownerIdRaw) : null
    const entryType = String(request.input('entry_type', 'risk')) as RaidEntryType
    const title = String(request.input('title', '')).trim()
    const probability = Number(request.input('probability', 3))
    const impact = Number(request.input('impact', 3))
    const financialImpact = Number(request.input('financial_impact', 0))
    const mitigationPlan = String(request.input('mitigation_plan', '')).trim() || null

    if (!projectId || !title) {
      session.flash('error', 'Proje ve kayıt başlığı zorunludur.')
      return response.redirect('/project/risks')
    }

    const risk = await projectEnterpriseService.createRisk({
      projectId,
      ownerId: Number.isFinite(ownerId) ? ownerId : null,
      entryType: ['risk', 'issue', 'change_request', 'decision'].includes(entryType)
        ? entryType
        : 'risk',
      title,
      probability,
      impact,
      financialImpact,
      mitigationPlan,
    })

    await audit.log({
      module: 'project',
      action: 'RAID Kaydı Oluşturuldu',
      summary: `${risk.code} — ${risk.title} kaydedildi (Skor: ${risk.score}).`,
      entityType: 'project_risk',
      entityId: risk.id,
    })

    session.flash('success', `${risk.code} numaralı kayıt oluşturuldu.`)
    return response.redirect('/project/risks')
  }

  /**
   * Updates RAID entry status
   */
  async updateRiskStatus({ params, request, response, session }: HttpContext) {
    const id = Number(params.id)
    const status = String(request.input('status', '')) as RaidStatus
    if (!['open', 'mitigating', 'escalated', 'closed'].includes(status)) {
      session.flash('error', 'Geçersiz kayıt durumu.')
      return response.redirect('/project/risks')
    }

    const risk = await projectEnterpriseService.updateRiskStatus(id, status)

    await audit.log({
      module: 'project',
      action: 'RAID Durumu Güncellendi',
      summary: `${risk.code} durumu "${risk.statusMeta.label}" olarak güncellendi.`,
      entityType: 'project_risk',
      entityId: risk.id,
    })

    session.flash('success', `${risk.code}: ${risk.statusMeta.label}.`)
    return response.redirect('/project/risks')
  }
}
