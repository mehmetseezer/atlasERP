import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import CrmLead from '../models/crm_lead.ts'
import CrmLeadLine from '../models/crm_lead_line.ts'
import CrmLeadStakeholder from '../models/crm_lead_stakeholder.ts'
import Contact from '../../contacts/models/contact.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import User from '#models/user'
import crmService from '../services/crm_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import {
  CRM_PRIORITY_LEVELS,
  CRM_LEAD_SOURCES,
  CRM_ACTIVITY_TYPES,
  isCrmLeadSource,
} from '../constants.ts'

export default class CrmOpportunityController {
  /**
   * GET /crm/create — Yeni Fırsat Oluşturma Ekranı
   */
  async create({ request, view }: HttpContext) {
    const requestedStage = String(request.input('stage', 'new')).trim()
    const [contacts, users, stages, lostReasons, products] = await Promise.all([
      Contact.query().orderBy('name', 'asc'),
      User.query().orderBy('full_name', 'asc'),
      crmService.getActiveStages(),
      crmService.getActiveLostReasons(),
      ProductTemplate.query().where('can_be_sold', true).orderBy('name', 'asc'),
    ])

    const defaultStage = stages.find((s) => s.slug === requestedStage) || stages[0]
    const today = new Date().toISOString().split('T')[0]
    const defaultClose = new Date(Date.now() + 21 * 86400000).toISOString().split('T')[0]

    return view.render('crm::opportunity_detail', {
      lead: null,
      contacts,
      users,
      stages,
      lostReasons,
      products,
      activities: [],
      priorities: Object.values(CRM_PRIORITY_LEVELS),
      sources: Object.values(CRM_LEAD_SOURCES),
      activityTypes: Object.values(CRM_ACTIVITY_TYPES),
      defaultStageSlug: defaultStage?.slug || 'new',
      defaultStartDate: today,
      defaultClosingDate: defaultClose,
    })
  }

  /**
   * POST /crm — Yeni Fırsat Kaydı
   */
  async store({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name || name.length < 2) {
      session.flash('error', 'Fırsat başlığı en az 2 karakter olmalıdır.')
      return response.redirect().back()
    }

    const contactIdRaw = request.input('contact_id')
    const contactId = contactIdRaw ? Number(contactIdRaw) : null
    let partnerName = String(request.input('partner_name', '')).trim() || null
    let email = String(request.input('email', '')).trim() || null
    let phone = String(request.input('phone', '')).trim() || null

    if (contactId) {
      const contact = await Contact.find(contactId)
      if (contact) {
        if (!partnerName) partnerName = contact.name
        if (!email) email = contact.email
        if (!phone) phone = contact.phone
      }
    }

    const expectedRevenue = Math.max(0, roundMoney(Number(request.input('expected_revenue')) || 0))
    const targetStage =
      (await crmService.resolveStage(request.input('stage'))) ||
      (await crmService.resolveStage('new'))

    const rawProb = request.input('probability')
    const probability =
      rawProb !== undefined && rawProb !== '' && rawProb !== null
        ? Math.min(100, Math.max(0, Math.round(Number(rawProb) || 0)))
        : (targetStage?.defaultProbability ?? 20)

    const priorityRaw = Number(request.input('priority'))
    const priority = priorityRaw === 2 || priorityRaw === 3 ? priorityRaw : 1

    const rawSource = String(request.input('source', 'direct')).trim()
    const source = isCrmLeadSource(rawSource) ? rawSource : 'direct'

    const userIdRaw = request.input('user_id')
    const userId = userIdRaw ? Number(userIdRaw) : null
    let assignedTo = String(request.input('assigned_to', '')).trim() || null
    if (userId) {
      const owner = await User.find(userId)
      if (owner) assignedTo = owner.fullName || owner.email
    }

    const today = new Date().toISOString().split('T')[0]
    const startDate = String(request.input('start_date', '')).trim() || today
    const closingDate = String(request.input('closing_date', '')).trim() || null
    const code = await crmService.generateOpportunityCode()

    const lead = new CrmLead()
    lead.code = code
    lead.name = name
    lead.contactId = contactId
    lead.partnerName = partnerName
    lead.email = email
    lead.phone = phone
    lead.expectedRevenue = expectedRevenue
    lead.probability = probability
    lead.stage = targetStage?.slug || 'new'
    lead.stageId = targetStage?.id || null
    lead.priority = priority
    lead.source = source
    lead.startDate = startDate
    lead.closingDate = closingDate
    lead.stageEnteredAt = DateTime.now()
    lead.userId = userId
    lead.assignedTo = assignedTo
    lead.companySize = String(request.input('company_size', '')).trim() || null
    lead.tags = String(request.input('tags', '')).trim() || null
    lead.notes = String(request.input('notes', '')).trim() || null
    if (targetStage?.isWon) lead.wonAt = DateTime.now()
    if (targetStage?.isLost) lead.lostAt = DateTime.now()
    await lead.save()

    await audit.log({
      module: 'crm',
      action: 'Oluşturuldu',
      summary: `${lead.name} (${lead.displayCode}) fırsatı oluşturuldu`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    session.flash('success', `"${lead.name}" (${lead.displayCode}) fırsatı oluşturuldu.`)
    return response.redirect(`/crm/${lead.id}`)
  }

  /**
   * GET /crm/:id — Dynamics 365 360° Fırsat Detay Ekranı (BPF + Kalemler + Aktivite Zaman Çizelgesi)
   */
  async show({ params, view, response, session }: HttpContext) {
    const leadId = Number(params.id)
    if (!Number.isInteger(leadId) || leadId <= 0) {
      session.flash('error', 'Geçersiz fırsat kimliği.')
      return response.redirect('/crm')
    }

    const [lead, contacts, users, stages, lostReasons, products, activities] = await Promise.all([
      CrmLead.query()
        .where('id', leadId)
        .preload('contact')
        .preload('salesOrder')
        .preload('stageRecord')
        .preload('lostReasonRecord')
        .preload('lines', (q) => q.preload('product').orderBy('id', 'asc'))
        .preload('stakeholders', (q) => q.orderBy('is_decision_maker', 'desc').orderBy('id', 'asc'))
        .first(),
      Contact.query().orderBy('name', 'asc'),
      User.query().orderBy('full_name', 'asc'),
      crmService.getActiveStages(),
      crmService.getActiveLostReasons(),
      ProductTemplate.query().where('can_be_sold', true).orderBy('name', 'asc'),
      crmService.getActivitiesForLead(leadId),
    ])

    if (!lead) {
      session.flash('error', 'Fırsat kaydı bulunamadı.')
      return response.redirect('/crm')
    }

    return view.render('crm::opportunity_detail', {
      lead,
      contacts,
      users,
      stages,
      lostReasons,
      products,
      activities,
      priorities: Object.values(CRM_PRIORITY_LEVELS),
      sources: Object.values(CRM_LEAD_SOURCES),
      activityTypes: Object.values(CRM_ACTIVITY_TYPES),
      defaultStageSlug: lead.stage,
      defaultStartDate: lead.startDate || new Date().toISOString().split('T')[0],
      defaultClosingDate: lead.closingDate || '',
    })
  }

  /**
   * POST /crm/:id — Fırsat Güncelleme
   */
  async update({ params, request, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const lead = Number.isInteger(leadId) && leadId > 0 ? await CrmLead.find(leadId) : null
    if (!lead) {
      session.flash('error', 'Fırsat bulunamadı.')
      return response.redirect('/crm')
    }

    const name = String(request.input('name', '')).trim()
    if (!name || name.length < 2) {
      session.flash('error', 'Fırsat başlığı en az 2 karakter olmalıdır.')
      return response.redirect().back()
    }

    const contactIdRaw = request.input('contact_id')
    const contactId = contactIdRaw ? Number(contactIdRaw) : null
    let partnerName = String(request.input('partner_name', '')).trim() || null
    let email = String(request.input('email', '')).trim() || null
    let phone = String(request.input('phone', '')).trim() || null

    if (contactId) {
      const contact = await Contact.find(contactId)
      if (contact) {
        if (!partnerName) partnerName = contact.name
        if (!email) email = contact.email
        if (!phone) phone = contact.phone
      }
    }

    const expectedRevenue = Math.max(0, roundMoney(Number(request.input('expected_revenue')) || 0))
    const targetStage = await crmService.resolveStage(request.input('stage') || lead.stage)

    const rawProb = request.input('probability')
    const probability =
      rawProb !== undefined && rawProb !== '' && rawProb !== null
        ? Math.min(100, Math.max(0, Math.round(Number(rawProb) || 0)))
        : (targetStage?.defaultProbability ?? lead.probability)

    const priorityRaw = Number(request.input('priority'))
    const priority = priorityRaw === 2 || priorityRaw === 3 ? priorityRaw : 1

    const rawSource = String(request.input('source', lead.source || 'direct')).trim()
    const source = isCrmLeadSource(rawSource) ? rawSource : lead.source || 'direct'

    const userIdRaw = request.input('user_id')
    const userId = userIdRaw ? Number(userIdRaw) : null
    let assignedTo = String(request.input('assigned_to', '')).trim() || null
    if (userId) {
      const owner = await User.find(userId)
      if (owner) assignedTo = owner.fullName || owner.email
    }

    lead.name = name
    lead.contactId = contactId
    lead.partnerName = partnerName
    lead.email = email
    lead.phone = phone
    lead.expectedRevenue = expectedRevenue
    lead.probability = probability
    if (targetStage) {
      lead.stage = targetStage.slug
      lead.stageId = targetStage.id
      if (targetStage.isWon && !lead.wonAt) lead.wonAt = DateTime.now()
      if (targetStage.isLost && !lead.lostAt) lead.lostAt = DateTime.now()
    }
    lead.priority = priority
    lead.source = source
    lead.startDate = String(request.input('start_date', '')).trim() || lead.startDate
    lead.closingDate = String(request.input('closing_date', '')).trim() || null
    lead.userId = userId
    lead.assignedTo = assignedTo
    lead.companySize = String(request.input('company_size', '')).trim() || null
    lead.tags = String(request.input('tags', '')).trim() || null
    lead.notes = String(request.input('notes', '')).trim() || null
    lead.lostReasonId = Number(request.input('lost_reason_id')) || lead.lostReasonId
    lead.lostNote = String(request.input('lost_note', '')).trim() || lead.lostNote

    await lead.save()

    await audit.log({
      module: 'crm',
      action: 'Güncellendi',
      summary: `${lead.name} fırsatı güncellendi`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    session.flash('success', `"${lead.name}" fırsatı güncellendi.`)
    return response.redirect(`/crm/${lead.id}`)
  }

  /**
   * POST /crm/:id/lines — Fırsat Ürün/Hizmet Kalemi Ekle
   */
  async storeLine({ params, request, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const lead = Number.isInteger(leadId) && leadId > 0 ? await CrmLead.find(leadId) : null
    if (!lead) {
      session.flash('error', 'Fırsat bulunamadı.')
      return response.redirect('/crm')
    }

    const productIdRaw = request.input('product_id')
    const productId = productIdRaw ? Number(productIdRaw) : null
    let description = String(request.input('description', '')).trim()
    let unitPrice = Math.max(0, roundMoney(Number(request.input('unit_price')) || 0))
    const quantity = Math.max(0.01, Number(request.input('quantity')) || 1)
    const discountRate = Math.min(100, Math.max(0, Number(request.input('discount_rate')) || 0))

    if (productId) {
      const product = await ProductTemplate.find(productId)
      if (product) {
        if (!description) description = product.name
        if (unitPrice <= 0) unitPrice = roundMoney(Number(product.price) || 0)
      }
    }

    if (!description) {
      session.flash('error', 'Lütfen ürün seçin veya kalem açıklaması girin.')
      return response.redirect().back()
    }

    const gross = quantity * unitPrice
    const subtotal = roundMoney(gross - (gross * discountRate) / 100)

    await CrmLeadLine.create({
      leadId: lead.id,
      productId,
      description,
      quantity,
      unitPrice,
      discountRate,
      subtotal,
    })

    await crmService.recalculateLeadRevenueFromLines(lead.id)
    session.flash('success', 'Ürün/hizmet kalemi eklendi ve fırsat tutarı güncellendi.')
    return response.redirect(`/crm/${lead.id}`)
  }

  /**
   * POST /crm/:id/lines/:lineId/delete — Fırsat Kalemi Sil
   */
  async destroyLine({ params, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const lineId = Number(params.lineId)
    const line = await CrmLeadLine.query().where('id', lineId).where('lead_id', leadId).first()
    if (line) {
      await line.delete()
      await crmService.recalculateLeadRevenueFromLines(leadId)
      session.flash('success', 'Kalem silindi.')
    }
    return response.redirect(`/crm/${leadId}`)
  }

  /**
   * POST /crm/:id/auto-assign — En Düşük İş Yüküne Sahip Satış Temsilcisini Ata
   */
  async autoAssign({ params, response, session }: HttpContext) {
    const leadId = Number(params.id)
    try {
      const users = await User.query().orderBy('id', 'asc')
      const salesTeam = users.map((u) => ({ id: u.id, name: u.fullName || u.email }))
      const result = await crmService.autoAssignLead(leadId, salesTeam)
      session.flash(
        'success',
        `Fırsat otomatik olarak "${result.assignedUserName}" temsilcisine atandı.`
      )
    } catch (err: any) {
      session.flash('error', err.message || 'Otomatik atama yapılamadı.')
    }
    return response.redirect().back()
  }

  /**
   * POST /crm/:id/activities — Aktivite Ekle
   */
  async storeActivity({ params, request, response, session, auth }: HttpContext) {
    const leadId = Number(params.id)
    const lead = Number.isInteger(leadId) && leadId > 0 ? await CrmLead.find(leadId) : null
    if (!lead) {
      session.flash('error', 'Fırsat bulunamadı.')
      return response.redirect('/crm')
    }

    const title = String(request.input('title', '')).trim()
    if (!title) {
      session.flash('error', 'Aktivite başlığı zorunludur.')
      return response.redirect().back()
    }

    await crmService.addActivity(lead.id, {
      type: String(request.input('type', 'note')),
      title,
      description: String(request.input('description', '')).trim() || null,
      dueDate: String(request.input('due_date', '')).trim() || null,
      userId: auth.user?.id || null,
      createdByName: auth.user?.fullName || auth.user?.email || 'Sistem',
    })

    session.flash('success', 'Aktivite zaman çizelgesine eklendi.')
    return response.redirect(`/crm/${lead.id}`)
  }

  /**
   * POST /crm/:id/activities/:activityId/toggle — Aktivite Tamamla / Geri Al
   */
  async toggleActivity({ params, response, session }: HttpContext) {
    const activityId = Number(params.activityId)
    const updated = await crmService.toggleActivity(activityId)
    if (!updated) {
      session.flash('error', 'Aktivite bulunamadı.')
    } else {
      session.flash(
        'success',
        updated.isCompleted ? 'Aktivite tamamlandı olarak işaretlendi.' : 'Aktivite tekrar açıldı.'
      )
    }
    return response.redirect().back()
  }

  /**
   * POST /crm/:id/activities/:activityId/delete — Aktivite Sil
   */
  async destroyActivity({ params, response, session }: HttpContext) {
    const activityId = Number(params.activityId)
    await crmService.deleteActivity(activityId)
    session.flash('success', 'Aktivite silindi.')
    return response.redirect().back()
  }

  /**
   * POST /crm/:id/stakeholders — Karar Verici / Paydaş Ekle (Dynamics 365 Buying Committee)
   */
  async storeStakeholder({ params, request, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const lead = Number.isInteger(leadId) && leadId > 0 ? await CrmLead.find(leadId) : null
    if (!lead) {
      session.flash('error', 'Fırsat bulunamadı.')
      return response.redirect('/crm')
    }

    const fullName = String(request.input('full_name', '')).trim()
    if (!fullName) {
      session.flash('error', 'Paydaş adı zorunludur.')
      return response.redirect().back()
    }

    const rawStance = String(request.input('stance', 'neutral')).trim()
    const stance = rawStance === 'champion' || rawStance === 'blocker' ? rawStance : 'neutral'

    await CrmLeadStakeholder.create({
      leadId: lead.id,
      fullName,
      roleTitle: String(request.input('role_title', '')).trim() || null,
      email: String(request.input('email', '')).trim() || null,
      phone: String(request.input('phone', '')).trim() || null,
      stance,
      isDecisionMaker:
        request.input('is_decision_maker') === '1' || request.input('is_decision_maker') === 'on',
      notes: String(request.input('notes', '')).trim() || null,
    })

    session.flash('success', `"${fullName}" fırsat paydaşlarına eklendi.`)
    return response.redirect(`/crm/${lead.id}`)
  }

  /**
   * POST /crm/:id/stakeholders/:stakeholderId/delete — Paydaş Kaldır
   */
  async destroyStakeholder({ params, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const stakeholderId = Number(params.stakeholderId)
    const item = await CrmLeadStakeholder.query()
      .where('id', stakeholderId)
      .where('lead_id', leadId)
      .first()
    if (item) {
      await item.delete()
      session.flash('info', `"${item.fullName}" paydaş listesinden kaldırıldı.`)
    }
    return response.redirect(`/crm/${leadId}`)
  }

  /**
   * POST /crm/:id/convert — Fırsatı Satış Siparişine Dönüştür
   */
  async convertToSales({ params, response, session }: HttpContext) {
    try {
      const salesOrder = await crmService.convertToSalesOrder(Number(params.id))
      session.flash('success', `Fırsat "${salesOrder.name}" Satış Siparişine dönüştürüldü.`)
      return response.redirect(`/sales/${salesOrder.id}`)
    } catch (err: any) {
      session.flash('error', `Dönüştürme hatası: ${err.message}`)
      return response.redirect().back()
    }
  }

  /**
   * POST /crm/:id/delete — Fırsatı Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const lead = await CrmLead.find(params.id)
    if (!lead) {
      session.flash('error', 'Fırsat bulunamadı.')
      return response.redirect('/crm')
    }
    const leadName = lead.name
    await lead.delete()
    await audit.log({
      module: 'crm',
      action: 'Silindi',
      summary: `${leadName} fırsatı silindi`,
      entityType: 'crm_lead',
      entityId: Number(params.id),
    })
    session.flash('success', `"${leadName}" fırsatı silindi.`)
    return response.redirect('/crm')
  }
}
