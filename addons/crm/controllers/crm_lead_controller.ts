import type { HttpContext } from '@adonisjs/core/http'
import CrmLead from '../models/crm_lead.ts'
import Contact from '../../contacts/models/contact.ts'
import crmService from '../services/crm_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import {
  isCrmStage,
  CRM_STAGE_DEFINITIONS,
  getCrmStageMeta,
  CRM_PRIORITY_LEVELS,
  isCrmPriority,
} from '../constants.ts'

export default class CrmLeadController {
  /**
   * 📊 Kanban Satış Hunisi (Pipeline Board)
   */
  async pipeline({ view }: HttpContext) {
    const [stats, leads] = await Promise.all([
      crmService.calculatePipelineKPIs(),
      CrmLead.query()
        .preload('contact')
        .preload('salesOrder')
        .orderBy('priority', 'desc')
        .orderBy('id', 'desc'),
    ])

    const stages = Object.values(CRM_STAGE_DEFINITIONS).map((def) => ({
      id: def.code,
      name: def.label,
      color: def.badgeColor,
      icon: def.icon,
    }))

    const columns = stages.map((st) => {
      const stageLeads = leads.filter((l) => l.stage === st.id)
      const stageTotal = stageLeads.reduce((sum, l) => sum + (Number(l.expectedRevenue) || 0), 0)
      return {
        ...st,
        leads: stageLeads,
        total: stageTotal,
        count: stageLeads.length,
      }
    })

    return view.render('crm::pipeline', {
      stats,
      columns,
    })
  }

  /**
   * 📋 Fırsatlar Liste Görünümü
   */
  async index({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const rawStage = request.input('stage', 'all')
    const stageFilter = isCrmStage(rawStage) || rawStage === 'all' ? rawStage : 'all'

    let query = CrmLead.query().preload('contact').preload('salesOrder').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${searchQuery}%`)
          .orWhereILike('partner_name', `%${searchQuery}%`)
          .orWhereILike('email', `%${searchQuery}%`)
      })
    }

    if (stageFilter && stageFilter !== 'all') {
      query = query.where('stage', stageFilter)
    }

    const leads = await query

    return view.render('crm::list', {
      leads,
      searchQuery,
      stageFilter,
      stages: CRM_STAGE_DEFINITIONS,
      priorities: CRM_PRIORITY_LEVELS,
    })
  }

  /**
   * ➕ Yeni Fırsat Formu
   */
  async create({ view }: HttpContext) {
    const contacts = await Contact.query().where('is_customer', true).orderBy('name', 'asc')
    return view.render('crm::lead_form', {
      lead: null,
      contacts: contacts.length ? contacts : await Contact.query().orderBy('name', 'asc'),
      auditLogs: [],
      stages: CRM_STAGE_DEFINITIONS,
      priorities: CRM_PRIORITY_LEVELS,
    })
  }

  /**
   * 💾 Yeni Fırsat Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const contactId = Number(request.input('contact_id')) || null
    const partnerName = (request.input('partner_name') || '').trim()
    const email = (request.input('email') || '').trim()
    const phone = (request.input('phone') || '').trim()
    const expectedRevenue = Math.max(0, Number(request.input('expected_revenue')) || 0)
    const rawStage = request.input('stage')
    // Won/Lost aşaması doğrudan kayıt oluşturma ile girilemez (pipeline yaşam döngüsü kuralı)
    const stage =
      isCrmStage(rawStage) &&
      rawStage !== CRM_STAGE_DEFINITIONS.won.code &&
      rawStage !== CRM_STAGE_DEFINITIONS.lost.code
        ? rawStage
        : CRM_STAGE_DEFINITIONS.new.code
    const stageMeta = getCrmStageMeta(stage)
    const rawProb = Number(request.input('probability'))
    const probability =
      Number.isFinite(rawProb) && rawProb >= 0 && rawProb <= 100
        ? rawProb
        : stageMeta.defaultProbability
    const closingDate = request.input('closing_date') || null
    const rawPriority = Number(request.input('priority'))
    const priority = isCrmPriority(rawPriority) ? rawPriority : 1
    const notes = (request.input('notes') || '').trim()

    if (!name) {
      session.flash('error', 'Lütfen fırsat başlığını girin.')
      return response.redirect().back()
    }

    const lead = new CrmLead()
    lead.name = name
    lead.contactId = contactId
    lead.partnerName = partnerName || null
    lead.email = email || null
    lead.phone = phone || null
    lead.expectedRevenue = expectedRevenue
    lead.probability = probability
    lead.closingDate = closingDate
    lead.stage = stage
    lead.priority = priority
    lead.notes = notes || null
    await lead.save()

    await audit.log({
      module: 'crm',
      action: 'Fırsat Oluşturuldu',
      summary: `"${name}" satış fırsatı kaydedildi (₺${expectedRevenue.toLocaleString('tr-TR')}).`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    session.flash('success', `"${name}" fırsatı başarıyla oluşturuldu.`)
    return response.redirect('/crm')
  }

  /**
   * 🔍 Fırsat Detayı
   */
  async show({ view, params, response, session }: HttpContext) {
    const leadId = Number(params.id)
    if (!leadId) {
      session.flash('error', 'Geçersiz fırsat numarası.')
      return response.redirect('/crm')
    }

    const [lead, contacts, auditLogs] = await Promise.all([
      CrmLead.query().where('id', leadId).preload('contact').preload('salesOrder').first(),
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
      audit.getForEntity('crm_lead', leadId),
    ])

    if (!lead) {
      session.flash('error', 'Fırsat bulunamadı.')
      return response.redirect('/crm')
    }

    return view.render('crm::lead_form', {
      lead,
      contacts: contacts.length ? contacts : await Contact.query().orderBy('name', 'asc'),
      auditLogs,
      stages: CRM_STAGE_DEFINITIONS,
      priorities: CRM_PRIORITY_LEVELS,
    })
  }

  /**
   * 🔀 Aşama Değiştir (Stage Update - Odoo Crm.Stage Otomasyon Standardı)
   */
  async updateStage({ params, request, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const lead = leadId ? await CrmLead.find(leadId) : null
    const rawStage = request.input('stage')
    const wantsJson =
      request.header('accept')?.includes('application/json') ||
      request.header('x-requested-with') === 'XMLHttpRequest'

    if (lead && isCrmStage(rawStage)) {
      const oldStage = lead.stage
      lead.stage = rawStage

      // 🎯 Odoo Standardı: Aşama değişiminde kazanma olasılığı hedef aşamanın varsayılan olasılığına otomatik senkronize edilir
      const newMeta = getCrmStageMeta(rawStage)
      lead.probability = newMeta.defaultProbability

      await lead.save()

      const oldMeta = getCrmStageMeta(oldStage)

      await audit.log({
        module: 'crm',
        action: 'Aşama Güncellendi',
        summary: `"${lead.name}" fırsatının aşaması "${oldMeta.label}" ➔ "${newMeta.label}" olarak değiştirildi.`,
        details: `Kazanma Olasılığı: %${newMeta.defaultProbability}`,
        entityType: 'crm_lead',
        entityId: lead.id,
      })

      if (wantsJson) {
        return response.json({
          success: true,
          message: `Aşama "${newMeta.label}" (%${newMeta.defaultProbability}) olarak güncellendi.`,
          lead: {
            id: lead.id,
            stage: lead.stage,
            probability: lead.probability,
            expectedRevenue: lead.expectedRevenue,
          },
        })
      }

      session.flash(
        'success',
        `Aşama "${newMeta.label}" (%${newMeta.defaultProbability}) olarak güncellendi.`
      )
      return response.redirect().back()
    }

    if (wantsJson) {
      return response
        .status(400)
        .json({ success: false, message: 'Fırsat veya geçerli aşama bulunamadı.' })
    }

    session.flash('error', 'Fırsat veya geçerli aşama bulunamadı.')
    return response.redirect().back()
  }

  /**
   * 🚀 Fırsatı Satış Siparişine Dönüştür
   */
  async convertToSales({ params, response, session }: HttpContext) {
    try {
      const leadId = Number(params.id)
      if (!leadId) {
        throw new Error('Geçersiz fırsat numarası.')
      }
      const salesOrder = await crmService.convertToSalesOrder(leadId)
      session.flash(
        'success',
        `Fırsat başarıyla "${salesOrder.ref}" satış siparişine dönüştürüldü!`
      )
      return response.redirect(`/sales/${salesOrder.id}`)
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Fırsat dönüştürülürken hata oluştu.'
      session.flash('error', msg)
      return response.redirect().back()
    }
  }

  /**
   * 🗑️ Fırsatı Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const lead = leadId ? await CrmLead.find(leadId) : null
    if (lead) {
      // Won stage'indeki ve sipariş bağlantılı fırsatlar korunur
      if (lead.stage === CRM_STAGE_DEFINITIONS.won.code && lead.salesOrderId) {
        session.flash(
          'error',
          'Kazanılmış ve satışa dönüştürülmüş bir fırsat silinemez. Önce bağlantılı siparişi iptal edin.'
        )
        return response.redirect(`/crm/${lead.id}`)
      }

      const name = lead.name
      await lead.delete()

      await audit.log({
        module: 'crm',
        action: 'Fırsat Silindi',
        summary: `"${name}" fırsatı silindi.`,
        entityType: 'crm_lead',
      })

      session.flash('success', `"${name}" fırsatı silindi.`)
    }
    return response.redirect('/crm')
  }
}
