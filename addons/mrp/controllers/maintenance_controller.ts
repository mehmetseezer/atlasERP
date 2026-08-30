import type { HttpContext } from '@adonisjs/core/http'
import MaintenanceRequest from '../models/maintenance_request.ts'
import MrpWorkcenter from '../models/mrp_workcenter.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export default class MaintenanceController {
  /**
   * 🛠️ Ekipman / Makine Bakım & Arıza Panosu (Kanban)
   */
  async index({ view, request }: HttpContext) {
    const typeFilter = request.input('type', 'all')
    const searchQuery = (request.input('q') || '').trim()

    let query = MaintenanceRequest.query().preload('workcenter').orderBy('id', 'desc')

    if (typeFilter && typeFilter !== 'all') {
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
      { id: 'new', name: 'Yeni Talep', color: 'blue', items: requests.filter((r) => r.stage === 'new') },
      { id: 'in_progress', name: 'Bakımda / Onarılıyor', color: 'amber', items: requests.filter((r) => r.stage === 'in_progress') },
      { id: 'repaired', name: 'Tamamlandı / Çalışır', color: 'emerald', items: requests.filter((r) => r.stage === 'repaired') },
      { id: 'scrap', name: 'Hurda / Servis Dışı', color: 'slate', items: requests.filter((r) => r.stage === 'scrap') },
    ]

    const stats = {
      total: requests.length,
      activeIssues: requests.filter((r) => r.stage === 'new' || r.stage === 'in_progress').length,
      preventive: requests.filter((r) => r.maintenanceType === 'preventive').length,
      repaired: requests.filter((r) => r.stage === 'repaired').length,
    }

    return view.render('mrp::maintenance/index', {
      stages,
      stats,
      workcenters,
      typeFilter,
      searchQuery,
      today: new Date().toISOString().split('T')[0],
    })
  }

  /**
   * ➕ Yeni Bakım / Arıza Bildirimi Oluştur
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const workcenterId = request.input('workcenter_id') ? Number(request.input('workcenter_id')) : null
    const maintenanceType = request.input('maintenance_type') || 'corrective'
    const technicianName = (request.input('technician_name') || 'Bakım Teknisyeni').trim()
    const requestDate = request.input('request_date') || new Date().toISOString().split('T')[0]
    const scheduleDate = request.input('schedule_date') || null
    const priority = Number(request.input('priority')) || 2
    const durationHours = Number(request.input('duration_hours')) || 1
    const description = (request.input('description') || '').trim() || null

    if (!name) {
      session.flash('error', 'Lütfen bakım konusu / arıza tanımını giriniz.')
      return response.redirect().back()
    }

    const ref = await generateSequence(MaintenanceRequest, {
      prefix: 'MNT',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'code',
    })

    const mnt = await MaintenanceRequest.create({
      code: ref,
      name,
      workcenterId,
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
    const mnt = await MaintenanceRequest.find(params.id)
    const stage = request.input('stage')
    const wantsJson =
      request.header('accept')?.includes('application/json') ||
      request.header('x-requested-with') === 'XMLHttpRequest'

    if (mnt && stage) {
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
    }

    if (wantsJson) {
      return response.status(400).json({ success: false, message: 'Bakım kaydı veya aşama bulunamadı.' })
    }

    return response.redirect().back()
  }

  /**
   * 🗑️ Bakım Bildirimini Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const mnt = await MaintenanceRequest.find(params.id)
    if (mnt) {
      await mnt.delete()
      session.flash('success', 'Bakım kaydı silindi.')
    }
    return response.redirect('/mrp/maintenance')
  }
}
