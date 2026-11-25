import type { HttpContext } from '@adonisjs/core/http'
import MrpWorkcenter from '../models/mrp_workcenter.ts'
import BomOperation from '../models/bom_operation.ts'
import ManufacturingOrderOperation from '../models/manufacturing_order_operation.ts'
import MaintenanceRequest from '../models/maintenance_request.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { DEFAULT_MRP_CONFIG } from '../constants.ts'

export default class WorkcenterController {
  /**
   * 🏭 İş Merkezleri & İstasyonlar Listesi
   */
  async index({ view }: HttpContext) {
    const workcenters = await MrpWorkcenter.query()
      .preload('operations')
      .preload('moOperations')
      .orderBy('code', 'asc')

    return view.render('mrp::workcenters', {
      workcenters,
    })
  }

  /**
   * ➕ Yeni İş Merkezi / İstasyon Tanımla
   */
  async store({ request, response, session }: HttpContext) {
    const code = (request.input('code') || '').trim().toUpperCase()
    const name = (request.input('name') || '').trim()
    const costPerHour = Math.max(
      0,
      Number(request.input('cost_per_hour')) || DEFAULT_MRP_CONFIG.defaultWorkcenterCost
    )
    const capacity = Math.max(
      0.1,
      Number(request.input('capacity')) || DEFAULT_MRP_CONFIG.defaultWorkcenterCapacity
    )
    const timeEfficiency = Math.max(
      1,
      Number(request.input('time_efficiency')) || DEFAULT_MRP_CONFIG.defaultEfficiencyPercent
    )
    const notes = (request.input('notes') || '').trim() || null

    if (!code || !name) {
      session.flash('error', 'İş merkezi kodu ve adı zorunludur.')
      return response.redirect().back()
    }

    const existing = await MrpWorkcenter.findBy('code', code)
    if (existing) {
      session.flash('error', `"${code}" koduna sahip bir iş merkezi zaten mevcut.`)
      return response.redirect().back()
    }

    const wc = await MrpWorkcenter.create({
      code,
      name,
      costPerHour,
      capacity,
      timeEfficiency,
      isActive: true,
      notes,
    })

    await audit.log({
      module: 'mrp',
      action: 'İş Merkezi Oluşturuldu',
      summary: `[${wc.code}] "${wc.name}" üretim iş istasyonu tanımlandı.`,
      details: `Saatlik Maliyet: ₺${costPerHour}, Kapasite: ${capacity}`,
      entityType: 'mrp_workcenter',
      entityId: wc.id,
    })

    session.flash('success', `[${wc.code}] "${wc.name}" iş istasyonu başarıyla kaydedildi.`)
    return response.redirect('/mrp/workcenters')
  }

  /**
   * 🗑️ İş Merkezini Sil (İlişkisel Bütünlük Kalkanı)
   */
  async destroy({ params, response, session }: HttpContext) {
    const wcId = Number(params.id)
    if (!wcId || Number.isNaN(wcId) || wcId <= 0) {
      session.flash('error', 'Geçersiz iş merkezi ID.')
      return response.redirect('/mrp/workcenters')
    }

    const wc = await MrpWorkcenter.find(wcId)
    if (!wc) {
      session.flash('error', 'İş merkezi bulunamadı.')
      return response.redirect('/mrp/workcenters')
    }

    // 🛡️ İlişkisel Bütünlük Kalkanı: Operasyon veya bakım bağlantısı var mı?
    const [bomOpsCount, moOpsCount, maintCount] = await Promise.all([
      BomOperation.query().where('workcenter_id', wcId).count('* as total'),
      ManufacturingOrderOperation.query().where('workcenter_id', wcId).count('* as total'),
      MaintenanceRequest.query().where('workcenter_id', wcId).count('* as total'),
    ])

    const totalRefs =
      Number((bomOpsCount[0] as unknown as { total: number })?.total ?? 0) +
      Number((moOpsCount[0] as unknown as { total: number })?.total ?? 0) +
      Number((maintCount[0] as unknown as { total: number })?.total ?? 0)

    if (totalRefs > 0) {
      session.flash(
        'error',
        `Bu iş merkezi silinemez! İstasyonla ilişkili ${totalRefs} adet operasyon rotası veya bakım kaydı bulunmaktadır.`
      )
      return response.redirect('/mrp/workcenters')
    }

    const name = wc.name
    const code = wc.code
    await wc.delete()

    await audit.log({
      module: 'mrp',
      action: 'İş Merkezi Silindi',
      summary: `[${code}] "${name}" iş istasyonu silindi.`,
      entityType: 'mrp_workcenter',
      entityId: wcId,
    })

    session.flash('success', `[${code}] "${name}" iş merkezi silindi.`)
    return response.redirect('/mrp/workcenters')
  }
}
