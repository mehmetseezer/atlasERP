import type { HttpContext } from '@adonisjs/core/http'
import MrpWorkcenter from '../models/mrp_workcenter.ts'
import audit from '../../../app/core/audit/audit_service.ts'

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
    const costPerHour = Number(request.input('cost_per_hour')) || 250
    const capacity = Number(request.input('capacity')) || 1.0
    const timeEfficiency = Number(request.input('time_efficiency')) || 100
    const notes = request.input('notes')

    if (!code || !name) {
      session.flash('error', 'İş merkezi kodu ve adı zorunludur.')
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
   * 🗑️ İş Merkezini Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const wc = await MrpWorkcenter.find(params.id)
    if (wc) {
      const name = wc.name
      await wc.delete()
      await audit.log({
        module: 'mrp',
        action: 'İş Merkezi Silindi',
        summary: `"${name}" iş istasyonu silindi.`,
        entityType: 'mrp_workcenter',
        entityId: Number(params.id),
      })
      session.flash('success', `"${name}" iş merkezi silindi.`)
    }
    return response.redirect('/mrp/workcenters')
  }
}
