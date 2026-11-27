import { DateTime } from 'luxon'
import type { HttpContext } from '@adonisjs/core/http'
import CrmLead from '../models/crm_lead.ts'
import CrmActivity from '../models/crm_activity.ts'
import Contact from '../../contacts/models/contact.ts'
import User from '#models/user'
import crmService from '../services/crm_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import {
  isCrmStage,
  CRM_STAGE_DEFINITIONS,
  getCrmStageMeta,
  CRM_PRIORITY_LEVELS,
  isCrmPriority,
  CRM_LEAD_SOURCES,
  isCrmLeadSource,
  CRM_LOST_REASONS,
  CRM_ACTIVITY_TYPES,
  DEFAULT_CRM_CONFIG,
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
      accentHex: def.accentHex,
      icon: def.icon,
      defaultProbability: def.defaultProbability,
    }))

    const columns = stages.map((st) => {
      const stageLeads = leads.filter((l) => l.stage === st.id)
      const stageTotal = stageLeads.reduce((sum, l) => sum + (Number(l.expectedRevenue) || 0), 0)
      const stageWeighted = stageLeads.reduce((sum, l) => sum + l.weightedRevenue, 0)
      return {
        ...st,
        leads: stageLeads,
        total: stageTotal,
        weightedTotal: stageWeighted,
        count: stageLeads.length,
      }
    })

    return view.render('crm::pipeline', {
      stats,
      columns,
      lostReasons: CRM_LOST_REASONS,
    })
  }

  /**
   * 📋 Fırsatlar Liste Görünümü (Fluent 2 DataGrid)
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

    const [leads, stats] = await Promise.all([query, crmService.calculatePipelineKPIs()])

    return view.render('crm::list', {
      leads,
      stats,
      searchQuery,
      stageFilter,
      stages: CRM_STAGE_DEFINITIONS,
      priorities: CRM_PRIORITY_LEVELS,
      sources: CRM_LEAD_SOURCES,
    })
  }

  /**
   * 📈 Satış Tahmini & CRM Analitik (Dynamics 365 Sales Insights)
   */
  async forecast({ view }: HttpContext) {
    const [stats, forecast, sourceBreakdown, upcomingActivities] = await Promise.all([
      crmService.calculatePipelineKPIs(),
      crmService.calculateForecastAnalytics(DEFAULT_CRM_CONFIG.monthlyQuota),
      crmService.getSourceAnalytics(),
      CrmActivity.query()
        .where('is_completed', false)
        .preload('lead')
        .orderBy('due_date', 'asc')
        .limit(10),
    ])

    const enrichedStages = Object.values(CRM_STAGE_DEFINITIONS)
      .filter((s) => s.code !== 'lost')
      .map((meta) => {
        const found = forecast.stageBreakdown.find((b) => b.stage === meta.code)
        return {
          ...meta,
          count: found?.count ?? 0,
          revenue: found?.revenue ?? 0,
          weighted: found?.weighted ?? 0,
          sharePct:
            forecast.nominalRevenue > 0
              ? Math.round(((found?.revenue ?? 0) / forecast.nominalRevenue) * 100)
              : 0,
        }
      })

    return view.render('crm::forecast', {
      stats,
      forecast,
      enrichedStages,
      sourceBreakdown,
      upcomingActivities,
    })
  }

  /**
   * ➕ Yeni Fırsat Formu
   */
  async create({ view }: HttpContext) {
    const [customerContacts, users] = await Promise.all([
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
      User.query().orderBy('full_name', 'asc'),
    ])
    const contacts = customerContacts.length
      ? customerContacts
      : await Contact.query().orderBy('name', 'asc')

    return view.render('crm::lead_form', {
      lead: null,
      contacts,
      users,
      activities: [],
      auditLogs: [],
      stages: CRM_STAGE_DEFINITIONS,
      priorities: CRM_PRIORITY_LEVELS,
      sources: CRM_LEAD_SOURCES,
      lostReasons: CRM_LOST_REASONS,
      activityTypes: CRM_ACTIVITY_TYPES,
    })
  }

  /**
   * 💾 Yeni Fırsat Kaydet
   */
  async store({ request, response, session, auth }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const contactId = Number(request.input('contact_id')) || null
    const partnerName = (request.input('partner_name') || '').trim()
    const email = (request.input('email') || '').trim()
    const phone = (request.input('phone') || '').trim()
    const expectedRevenue = Math.max(0, Number(request.input('expected_revenue')) || 0)
    const rawStage = request.input('stage')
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
    const rawSource = request.input('source')
    const source = isCrmLeadSource(rawSource) ? rawSource : 'direct'
    const tags = (request.input('tags') || '').trim()
    const notes = (request.input('notes') || '').trim()

    let userId = Number(request.input('user_id')) || null
    let assignedTo = (request.input('assigned_to') || '').trim() || null
    if (userId) {
      const owner = await User.find(userId)
      if (owner) assignedTo = owner.fullName || owner.email
    } else if (!assignedTo && auth.user) {
      userId = auth.user.id
      assignedTo = auth.user.fullName || auth.user.email
    }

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
    lead.source = source
    lead.tags = tags || null
    lead.userId = userId
    lead.assignedTo = assignedTo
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
    return response.redirect(`/crm/${lead.id}`)
  }

  /**
   * 🔍 Fırsat Detayı & Düzenleme (Dynamics 365 View-Mode → Edit-Mode Object Page)
   */
  async show({ view, params, response, session }: HttpContext) {
    const leadId = Number(params.id)
    if (!leadId) {
      session.flash('error', 'Geçersiz fırsat numarası.')
      return response.redirect('/crm')
    }

    const [lead, customerContacts, users, activities, auditLogs] = await Promise.all([
      CrmLead.query().where('id', leadId).preload('contact').preload('salesOrder').first(),
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
      User.query().orderBy('full_name', 'asc'),
      CrmActivity.query()
        .where('lead_id', leadId)
        .orderBy('is_completed', 'asc')
        .orderBy('due_date', 'asc')
        .orderBy('id', 'desc'),
      audit.getForEntity('crm_lead', leadId),
    ])

    if (!lead) {
      session.flash('error', 'Fırsat bulunamadı.')
      return response.redirect('/crm')
    }

    const contacts = customerContacts.length
      ? customerContacts
      : await Contact.query().orderBy('name', 'asc')

    return view.render('crm::lead_form', {
      lead,
      contacts,
      users,
      activities,
      auditLogs,
      stages: CRM_STAGE_DEFINITIONS,
      priorities: CRM_PRIORITY_LEVELS,
      sources: CRM_LEAD_SOURCES,
      lostReasons: CRM_LOST_REASONS,
      activityTypes: CRM_ACTIVITY_TYPES,
    })
  }

  /**
   * ✏️ Fırsat Bilgilerini Güncelle (POST /crm/:id)
   */
  async update({ params, request, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const lead = leadId ? await CrmLead.find(leadId) : null
    if (!lead) {
      session.flash('error', 'Güncellenecek fırsat bulunamadı.')
      return response.redirect('/crm')
    }

    const name = (request.input('name') || '').trim()
    if (!name) {
      session.flash('error', 'Fırsat başlığı boş bırakılamaz.')
      return response.redirect().back()
    }

    const contactId = Number(request.input('contact_id')) || null
    const partnerName = (request.input('partner_name') || '').trim()
    const email = (request.input('email') || '').trim()
    const phone = (request.input('phone') || '').trim()
    const expectedRevenue = Math.max(0, Number(request.input('expected_revenue')) || 0)
    const rawProb = Number(request.input('probability'))
    const probability =
      Number.isFinite(rawProb) && rawProb >= 0 && rawProb <= 100 ? rawProb : lead.probability
    const closingDate = request.input('closing_date') || null
    const rawPriority = Number(request.input('priority'))
    const priority = isCrmPriority(rawPriority) ? rawPriority : lead.priority
    const rawSource = request.input('source')
    const source = isCrmLeadSource(rawSource) ? rawSource : lead.source || 'direct'
    const tags = (request.input('tags') || '').trim()
    const notes = (request.input('notes') || '').trim()

    const userId = Number(request.input('user_id')) || null
    let assignedTo = lead.assignedTo
    if (userId) {
      const owner = await User.find(userId)
      assignedTo = owner ? owner.fullName || owner.email : assignedTo
    } else if (request.input('user_id') === '') {
      assignedTo = null
    }

    lead.name = name
    lead.contactId = contactId
    lead.partnerName = partnerName || null
    lead.email = email || null
    lead.phone = phone || null
    lead.expectedRevenue = expectedRevenue
    lead.probability = probability
    lead.closingDate = closingDate
    lead.priority = priority
    lead.source = source
    lead.tags = tags || null
    lead.userId = userId
    lead.assignedTo = assignedTo
    lead.notes = notes || null
    await lead.save()

    await audit.log({
      module: 'crm',
      action: 'Fırsat Güncellendi',
      summary: `"${lead.name}" fırsat kartı güncellendi (₺${expectedRevenue.toLocaleString('tr-TR')}, %${probability}).`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    session.flash('success', `"${lead.name}" fırsatı güncellendi.`)
    return response.redirect(`/crm/${lead.id}`)
  }

  /**
   * 🔀 Aşama Değiştir (Business Process Flow & Kanban Drag/Drop)
   */
  async updateStage({ params, request, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const lead = leadId ? await CrmLead.find(leadId) : null
    const rawStage = request.input('stage')
    const lostReason = (request.input('lost_reason') || '').trim() || null
    const lostNote = (request.input('lost_note') || '').trim() || null
    const wantsJson =
      request.header('accept')?.includes('application/json') ||
      request.header('x-requested-with') === 'XMLHttpRequest'

    if (lead && isCrmStage(rawStage)) {
      const oldStage = lead.stage
      lead.stage = rawStage

      const newMeta = getCrmStageMeta(rawStage)
      lead.probability = newMeta.defaultProbability

      if (rawStage === 'won') {
        lead.wonAt = lead.wonAt || DateTime.now()
        lead.lostReason = null
        lead.lostNote = null
      } else if (rawStage === 'lost') {
        lead.lostReason = lostReason || lead.lostReason || 'other'
        lead.lostNote = lostNote
      } else {
        lead.lostReason = null
        lead.lostNote = null
      }

      await lead.save()

      const oldMeta = getCrmStageMeta(oldStage)

      await audit.log({
        module: 'crm',
        action: 'Aşama Güncellendi',
        summary: `"${lead.name}" fırsatının aşaması "${oldMeta.label}" ➔ "${newMeta.label}" olarak değiştirildi.`,
        details:
          rawStage === 'lost' && lostReason
            ? `Kazanma Olasılığı: %0 · Kaybetme Nedeni: ${lostReason}`
            : `Kazanma Olasılığı: %${newMeta.defaultProbability}`,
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
   * 🎯 Tek Tıkla İş Yüküne Göre Otomatik Temsilci Ata
   */
  async autoAssign({ params, response, session }: HttpContext) {
    try {
      const leadId = Number(params.id)
      const users = await User.query().orderBy('id', 'asc')
      const candidates = users.map((u) => ({ id: u.id, name: u.fullName || u.email }))
      if (!candidates.length) {
        throw new Error('Atanabilecek sistem kullanıcısı bulunamadı.')
      }

      const result = await crmService.autoAssignLead(leadId, candidates)

      await audit.log({
        module: 'crm',
        action: 'Otomatik Temsilci Atandı',
        summary: `"${result.lead.name}" fırsatı iş yükü dengesine göre ${result.assignedUserName} temsilcisine atandı.`,
        entityType: 'crm_lead',
        entityId: result.lead.id,
      })

      session.flash(
        'success',
        `Fırsat otomatik olarak "${result.assignedUserName}" temsilcisine atandı.`
      )
    } catch (error: unknown) {
      session.flash('error', error instanceof Error ? error.message : 'Otomatik atama başarısız.')
    }
    return response.redirect().back()
  }

  /**
   * 📅 Yeni CRM Aktivitesi Ekle (Arama / Toplantı / E-posta / Görev / Not)
   */
  async storeActivity({ params, request, response, session, auth }: HttpContext) {
    const leadId = Number(params.id)
    const lead = leadId ? await CrmLead.find(leadId) : null
    if (!lead) {
      session.flash('error', 'Fırsat bulunamadı.')
      return response.redirect('/crm')
    }

    const title = (request.input('title') || '').trim()
    if (!title) {
      session.flash('error', 'Lütfen aktivite başlığını girin.')
      return response.redirect().back()
    }

    await crmService.logActivity({
      leadId: lead.id,
      type: request.input('type', 'note'),
      title,
      description: request.input('description') || null,
      dueDate: request.input('due_date') || null,
      userId: auth.user?.id || null,
      createdByName: auth.user?.fullName || auth.user?.email || 'Sistem',
    })

    session.flash('success', `"${title}" aktivitesi kaydedildi.`)
    return response.redirect(`/crm/${lead.id}#activities`)
  }

  /**
   * ✅ Aktivite Durumunu Değiştir
   */
  async toggleActivity({ params, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const activityId = Number(params.activityId)
    const updated = await crmService.toggleActivity(leadId, activityId)
    if (updated) {
      session.flash(
        'success',
        updated.isCompleted ? 'Aktivite tamamlandı olarak işaretlendi.' : 'Aktivite tekrar açıldı.'
      )
    }
    return response.redirect(`/crm/${leadId}#activities`)
  }

  /**
   * 🗑️ Aktiviteyi Sil
   */
  async destroyActivity({ params, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const activityId = Number(params.activityId)
    await crmService.deleteActivity(leadId, activityId)
    session.flash('success', 'Aktivite silindi.')
    return response.redirect(`/crm/${leadId}#activities`)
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
