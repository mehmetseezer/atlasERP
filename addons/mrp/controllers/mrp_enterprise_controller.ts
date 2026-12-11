import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import mrpEnterpriseService from '../services/mrp_enterprise_service.ts'
import { DOWNTIME_CATEGORY_LABELS, DOWNTIME_REASON_LABELS } from '../domain/mrp_analytics_engine.ts'
import type { DowntimeCategory } from '../models/mrp_downtime_log.ts'

export default class MrpEnterpriseController {
  /**
   * Shop Floor Control (MES) Operator Console
   */
  async shopFloor({ view, request }: HttpContext) {
    const wcParam = request.input('workcenter_id')
    const workcenterId = wcParam ? Number(wcParam) : null
    const status = request.input('status', 'all')

    const data = await mrpEnterpriseService.getShopFloorWorkspace({
      workcenterId: Number.isFinite(workcenterId) && workcenterId ? workcenterId : null,
      status,
    })

    return view.render('mrp::shop_floor', data)
  }

  /**
   * Transitions a Shop Floor operation (start / pause / block / complete)
   */
  async transitionOperation({ params, request, response, session }: HttpContext) {
    const id = Number(params.id)
    const action = String(params.action || '')

    if (!['start', 'pause', 'block', 'complete'].includes(action)) {
      session.flash('error', 'Geçersiz saha operasyonu aksiyonu.')
      return response.redirect().back()
    }

    const actualDurationRaw = request.input('actual_duration')
    const actualDuration = actualDurationRaw ? Number(actualDurationRaw) : null

    const op = await mrpEnterpriseService.transitionOperation(
      id,
      action as 'start' | 'pause' | 'block' | 'complete',
      Number.isFinite(actualDuration) ? actualDuration : null
    )

    const actionLabels: Record<string, string> = {
      start: 'Operasyon başlatıldı',
      pause: 'Operasyon duraklatıldı',
      block: 'Operasyon arıza/engel olarak işaretlendi',
      complete: 'Operasyon tamamlandı',
    }

    await audit.log({
      module: 'mrp',
      action: actionLabels[action] || 'Operasyon Güncellendi',
      summary: `${op.name} (${op.order?.ref || '#' + op.moId}) — ${actionLabels[action]}`,
      entityType: 'mrp_operation',
      entityId: op.id,
    })

    session.flash('success', `${op.name}: ${actionLabels[action]}.`)
    return response.redirect().back()
  }

  /**
   * Material Requirements Planning & Work Center Finite Capacity Planning
   */
  async planning({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const data = await mrpEnterpriseService.getPlanningWorkspace(companyId)
    return view.render('mrp::planning', data)
  }

  /**
   * OEE, Downtime & MO Cost Variance Analytics
   */
  async analytics({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const data = await mrpEnterpriseService.getAnalyticsWorkspace(companyId)

    return view.render('mrp::analytics', {
      ...data,
      downtimeCategoryLabels: DOWNTIME_CATEGORY_LABELS,
      downtimeReasonLabels: DOWNTIME_REASON_LABELS,
    })
  }

  /**
   * Records a work center downtime event
   */
  async storeDowntime({ request, response, session, auth }: HttpContext) {
    const workcenterId = Number(request.input('workcenter_id'))
    const durationMinutes = Number(request.input('duration_minutes'))
    const category = String(request.input('category', 'unplanned')) as DowntimeCategory
    const reasonCode = String(request.input('reason_code', 'breakdown'))
    const occurredOn = String(request.input('occurred_on', '')).trim() || undefined
    const notes = String(request.input('notes', '')).trim() || null

    if (!workcenterId || !Number.isFinite(durationMinutes) || durationMinutes <= 0) {
      session.flash('error', 'Geçerli bir iş merkezi ve pozitif duruş süresi (dakika) giriniz.')
      return response.redirect('/mrp/analytics')
    }

    const user = (auth as { user?: { fullName?: string; email?: string } })?.user
    const recordedBy = user?.fullName || user?.email || 'Sistem'

    const log = await mrpEnterpriseService.logDowntime({
      workcenterId,
      category: ['unplanned', 'planned', 'changeover', 'material_wait'].includes(category)
        ? category
        : 'unplanned',
      reasonCode,
      durationMinutes,
      occurredOn,
      recordedBy,
      notes,
    })

    await audit.log({
      module: 'mrp',
      action: 'Duruş Kaydı Oluşturuldu',
      summary: `İş merkezi #${workcenterId} için ${durationMinutes} dk duruş kaydedildi.`,
      entityType: 'mrp_downtime',
      entityId: log.id,
    })

    session.flash('success', `${durationMinutes} dakikalık duruş kaydı başarıyla eklendi.`)
    return response.redirect('/mrp/analytics')
  }
}
