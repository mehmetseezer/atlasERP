import type { HttpContext } from '@adonisjs/core/http'
import MaintenanceRequest from '../models/maintenance_request.ts'
import MrpWorkcenter from '../models/mrp_workcenter.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import {
  isMaintenanceStage,
  isMaintenanceType,
  MAINTENANCE_STAGE_DEFINITIONS,
  DEFAULT_MRP_CONFIG,
} from '../constants.ts'

export default class MaintenanceController {
  /**
   * 🛠️ Ekipman / Makine Bakım & Arıza Panosu (Kanban)
   */
  async index({ view, request }: HttpContext) {
    const typeFilter = request.input('type', 'all')
    const searchQuery = (request.input('q') || '').trim()

    let query = MaintenanceRequest.query().preload('workcenter').orderBy('id', 'desc')

    if (typeFilter && typeFilter !== 'all' && isMaintenanceType(typeFilter)) {
      query = query.where('maintenance_type', typeFilter)
    }

    if (searchQuery) {
      query = query.where((q) => {
        q.whereILike('name', `%${searchQuery}%`)
          .orWhereILike('code', `%${searchQuery}%`)
          .orWhereILike('technician_name', `%${searchQuery}%`)
      })
    }

    const [requests, workcenters] = await Promise.all([
      query,
      MrpWorkcenter.query().orderBy('name', 'asc'),
    ])

    // Kanban sütunları
    const stages = [
      {
        id: 'new',
        name: MAINTENANCE_STAGE_DEFINITIONS.new.label,
        color: 'blue',
        items: requests.filter((r) => r.stage === 'new'),
      },
      {
        id: 'in_progress',
        name: MAINTENANCE_STAGE_DEFINITIONS.in_progress.label,
        color: 'amber',
        items: requests.filter((r) => r.stage === 'in_progress'),
      },
      {
        id: 'repaired',
        name: MAINTENANCE_STAGE_DEFINITIONS.repaired.label,
        color: 'emerald',
        items: requests.filter((r) => r.stage === 'repaired'),
      },
      {
        id: 'scrap',
        name: MAINTENANCE_STAGE_DEFINITIONS.scrap.label,
        color: 'slate',
        items: requests.filter((r) => r.stage === 'scrap'),
      },
    ]

    const stats = {
      total: requests.length,
      activeIssues: requests.filter((r) => r.stage === 'new' || r.stage === 'in_progress').length,
      preventive: requests.filter((r) => r.maintenanceType === 'preventive').length,
      repaired: requests.filter((r) => r.stage === 'repaired').length,
    }

    const groupedRequests = {
      new: requests.filter((r) => r.stage === 'new'),
      in_progress: requests.filter((r) => r.stage === 'in_progress'),
      blocked: requests.filter((r) => r.stage === 'scrap'),
      repaired: requests.filter((r) => r.stage === 'repaired'),
    }

    return view.render('mrp::maintenance/index', {
      stages,
      requests: groupedRequests,
      stats,
      workcenters,
      typeFilter: isMaintenanceType(typeFilter) ? typeFilter : 'all',
      searchQuery,
      today: new Date().toISOString().split('T')[0],
    })
  }

  /**
   * ➕ Yeni Bakım / Arıza Bildirimi Oluştur
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const workcenterId = request.input('workcenter_id')
      ? Number(request.input('workcenter_id'))
      : null
    const rawType = request.input('maintenance_type')
    const maintenanceType = isMaintenanceType(rawType) ? rawType : 'corrective'
    const technicianName = (request.input('technician_name') || 'Bakım Teknisyeni').trim()
    const requestDate = request.input('request_date') || new Date().toISOString().split('T')[0]
    const scheduleDate = request.input('schedule_date') || null
    const priority = Math.min(4, Math.max(1, Number(request.input('priority')) || 2))
    const durationHours = Math.max(0.5, Number(request.input('duration_hours')) || 1)
    const description = (request.input('description') || '').trim() || null

    if (!name) {
      session.flash('error', 'Lütfen bakım konusu / arıza tanımını giriniz.')
      return response.redirect().back()
    }

    const prefix = DEFAULT_MRP_CONFIG.maintenancePrefix.replace('-', '')
    const ref = await generateSequence(MaintenanceRequest, {
      prefix,
      year: new Date().getFullYear(),
      padding: 4,
      column: 'code',
    })

    const mnt = await MaintenanceRequest.create({
      code: ref,
      name,
      workcenterId: workcenterId && !Number.isNaN(workcenterId) ? workcenterId : null,
      maintenanceType,
      technicianName,
      requestDate,
      scheduleDate,
      priority,
      durationHours,
      stage: 'new',
      description,
    })

    await audit.log({
      module: 'mrp',
      action: 'Bakım Bildirimi Açıldı',
      summary: `[${mnt.code}] "${mnt.name}" (${maintenanceType === 'preventive' ? 'Periyodik' : 'Arıza'}) bakım kaydı oluşturuldu.`,
      entityType: 'maintenance_request',
      entityId: mnt.id,
    })

    session.flash('success', `[${mnt.code}] bakım bildirimi başarıyla oluşturuldu.`)
    return response.redirect('/mrp/maintenance')
  }

  /**
   * 🔄 Bakım Aşamasını Güncelle (Stage Update)
   */
  async updateStage({ params, request, response, session }: HttpContext) {
    const mntId = Number(params.id)
    if (!mntId || Number.isNaN(mntId) || mntId <= 0) {
      return response.status(400).json({ success: false, message: 'Geçersiz bakım ID.' })
    }

    const mnt = await MaintenanceRequest.find(mntId)
    const stage = request.input('stage')
    const wantsJson =
      request.header('accept')?.includes('application/json') ||
      request.header('x-requested-with') === 'XMLHttpRequest'

    if (mnt && isMaintenanceStage(stage)) {
      mnt.stage = stage
      await mnt.save()

      await audit.log({
        module: 'mrp',
        action: 'Bakım Aşaması Güncellendi',
        summary: `[${mnt.code}] bakım aşaması [${stage}] olarak güncellendi.`,
        entityType: 'maintenance_request',
        entityId: mnt.id,
      })

      if (wantsJson) {
        return response.json({
          success: true,
          message: `[${mnt.code}] bakım aşaması güncellendi.`,
          maintenance: {
            id: mnt.id,
            stage: mnt.stage,
          },
        })
      }

      session.flash('success', 'Bakım aşaması güncellendi.')
      return response.redirect().back()
    }

    if (wantsJson) {
      return response
        .status(400)
        .json({ success: false, message: 'Bakım kaydı veya geçerli aşama bulunamadı.' })
    }

    session.flash('error', 'Geçersiz aşama veya kayıt bulunamadı.')
    return response.redirect().back()
  }

  /**
   * 🗑️ Bakım Bildirimini Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const mntId = Number(params.id)
    if (mntId && !Number.isNaN(mntId) && mntId > 0) {
      const mnt = await MaintenanceRequest.find(mntId)
      if (mnt) {
        const code = mnt.code
        await mnt.delete()
        await audit.log({
          module: 'mrp',
          action: 'Bakım Bildirimi Silindi',
          summary: `[${code}] bakım kaydı silindi.`,
          entityType: 'maintenance_request',
          entityId: mntId,
        })
        session.flash('success', `[${code}] bakım kaydı silindi.`)
      }
    }
    return response.redirect('/mrp/maintenance')
  }
}
