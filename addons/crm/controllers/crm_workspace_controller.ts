import type { HttpContext } from '@adonisjs/core/http'
import CrmLead from '../models/crm_lead.ts'
import CrmActivity from '../models/crm_activity.ts'
import CrmTeam from '../models/crm_team.ts'
import User from '#models/user'
import crmService from '../services/crm_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import { CRM_LEAD_SOURCES, CRM_ACTIVITY_TYPES, isCrmLeadSource } from '../constants.ts'

function slugifyCode(name: string): string {
  return name
    .toUpperCase()
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ş/g, 'S')
    .replace(/İ/g, 'I')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .substring(0, 24)
}

export default class CrmWorkspaceController {
  /**
   * GET /crm/leads — Odoo CRM Aday Müşteriler (Pre-Qualification Leads Inbox)
   */
  async leads({ request, response, view }: HttpContext) {
    const sourceFilter = String(request.input('source', 'all') || 'all').trim()
    const paginationOpts = parsePagination(request, 25)

    let query = CrmLead.query()
      .where('record_type', 'lead')
      .preload('team')
      .orderBy('lead_score', 'desc')
      .orderBy('id', 'desc')

    if (sourceFilter !== 'all') {
      query = query.where('source', sourceFilter)
    }

    if (request.input('export') === 'csv') {
      const exportRows = await query
      return sendCsvExport(
        response,
        'crm_aday_musteriler',
        [
          { header: 'Kod', value: (l) => l.displayCode },
          { header: 'Aday Başlığı', value: (l) => l.name },
          { header: 'Firma / Kişi', value: (l) => l.partnerName || '' },
          { header: 'E-posta', value: (l) => l.email || '' },
          { header: 'Telefon', value: (l) => l.phone || '' },
          { header: 'Kaynak', value: (l) => l.sourceMeta.label },
          { header: 'Aday Skoru', value: (l) => l.leadScore },
          { header: 'Tahmini Bütçe (TRY)', value: (l) => Number(l.expectedRevenue) || 0 },
        ],
        exportRows
      )
    }

    const [paginated, allRawLeads, teams, users] = await Promise.all([
      paginateQuery(query, paginationOpts),
      CrmLead.query().where('record_type', 'lead'),
      CrmTeam.query().where('is_active', true).orderBy('id', 'asc'),
      User.query().orderBy('full_name', 'asc'),
    ])

    const highScoreCount = allRawLeads.filter((l) => (Number(l.leadScore) || 0) >= 70).length
    const totalPotential = roundMoney(
      allRawLeads.reduce((sum, l) => sum + (Number(l.expectedRevenue) || 0), 0)
    )

    return view.render('crm::leads_inbox', {
      leads: paginated.data,
      pagination: paginated.meta,
      teams,
      users,
      sources: Object.values(CRM_LEAD_SOURCES),
      sourceFilter,
      summary: {
        total: allRawLeads.length,
        highScoreCount,
        totalPotential,
      },
    })
  }

  /**
   * POST /crm/leads — Hızlı Aday Müşteri (Lead) Kaydı
   */
  async storeLead({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name || name.length < 2) {
      session.flash('error', 'Aday başlığı en az 2 karakter olmalıdır.')
      return response.redirect('/crm/leads')
    }

    const partnerName = String(request.input('partner_name', '')).trim() || null
    const email = String(request.input('email', '')).trim() || null
    const phone = String(request.input('phone', '')).trim() || null
    const rawSource = String(request.input('source', 'website')).trim()
    const source = isCrmLeadSource(rawSource) ? rawSource : 'website'
    const expectedRevenue = Math.max(0, roundMoney(Number(request.input('expected_revenue')) || 0))
    const teamId = Number(request.input('team_id')) || null

    // Simple transparent lead score calculation based on completeness & potential
    let score = 35
    if (email) score += 15
    if (phone) score += 15
    if (partnerName) score += 10
    if (expectedRevenue >= 100000) score += 15
    else if (expectedRevenue > 0) score += 5
    score = Math.min(98, score)

    const newStage = await crmService.resolveStage('new')
    const code = await crmService.generateOpportunityCode()

    const lead = await CrmLead.create({
      recordType: 'lead',
      code,
      name,
      partnerName,
      email,
      phone,
      source,
      expectedRevenue,
      probability: newStage?.defaultProbability ?? 20,
      stage: 'new',
      stageId: newStage?.id || null,
      teamId,
      leadScore: score,
      priority: score >= 75 ? 2 : 1,
      startDate: new Date().toISOString().split('T')[0],
      notes: String(request.input('notes', '')).trim() || null,
    })

    await audit.log({
      module: 'crm',
      action: 'Aday Oluşturuldu',
      summary: `Yeni aday müşteri kaydedildi: ${lead.name} (Skor: ${lead.leadScore})`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    session.flash('success', `"${lead.name}" aday havuzuna eklendi (Skor: ${lead.leadScore}/100).`)
    return response.redirect('/crm/leads')
  }

  /**
   * POST /crm/leads/:id/qualify — Adayı Satış Fırsatına Dönüştür (Convert Lead → Opportunity)
   */
  async qualifyLead({ params, request, response, session }: HttpContext) {
    const lead = await CrmLead.find(params.id)
    if (!lead) {
      session.flash('error', 'Aday kaydı bulunamadı.')
      return response.redirect('/crm/leads')
    }

    const qualifiedStage =
      (await crmService.resolveStage('qualified')) || (await crmService.resolveStage('new'))
    const teamId = Number(request.input('team_id')) || lead.teamId
    const userId = Number(request.input('user_id')) || lead.userId

    lead.recordType = 'opportunity'
    if (qualifiedStage) {
      lead.stage = qualifiedStage.slug
      lead.stageId = qualifiedStage.id
      lead.probability = qualifiedStage.defaultProbability
    }
    if (teamId) lead.teamId = teamId
    if (userId) {
      const owner = await User.find(userId)
      if (owner) {
        lead.userId = owner.id
        lead.assignedTo = owner.fullName || owner.email
      }
    }
    if (!lead.closingDate) {
      lead.closingDate = new Date(Date.now() + 21 * 86400000).toISOString().split('T')[0]
    }
    await lead.save()

    await audit.log({
      module: 'crm',
      action: 'Fırsata Dönüştürüldü',
      summary: `Aday müşteri satış fırsatına dönüştürüldü: ${lead.name}`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    session.flash(
      'success',
      `"${lead.name}" nitelikli satış fırsatına dönüştürüldü ve huniye alındı.`
    )
    return response.redirect(`/crm/${lead.id}`)
  }

  /**
   * POST /crm/leads/import — Toplu CSV Aday İçe Aktarma (Baslik,Firma,Eposta,Telefon,Butce,Kaynak)
   */
  async importCsvLeads({ request, response, session }: HttpContext) {
    const rawCsv = String(request.input('csv_data', '')).trim()
    if (!rawCsv) {
      session.flash('error', 'Lütfen içe aktarılacak CSV satırlarını yapıştırın.')
      return response.redirect('/crm/leads')
    }

    const lines = rawCsv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)

    const newStage = await crmService.resolveStage('new')
    const today = new Date().toISOString().split('T')[0]
    let importedCount = 0

    for (const [idx, line] of lines.entries()) {
      const sep = line.includes(';') ? ';' : ','
      const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''))
      const name = cols[0] || ''

      // Skip header row if detected
      if (idx === 0 && /baslik|başlık|ad|name|title/i.test(name)) {
        continue
      }
      if (name.length < 2) continue

      const partnerName = cols[1] || null
      const email = cols[2] || null
      const phone = cols[3] || null
      const expectedRevenue = Math.max(0, roundMoney(Number(cols[4]) || 0))
      const rawSource = (cols[5] || 'event').toLowerCase()
      const source = isCrmLeadSource(rawSource) ? rawSource : 'event'

      let score = 35
      if (email) score += 15
      if (phone) score += 15
      if (partnerName) score += 10
      if (expectedRevenue >= 100000) score += 15
      else if (expectedRevenue > 0) score += 5

      const code = await crmService.generateOpportunityCode()
      await CrmLead.create({
        recordType: 'lead',
        code,
        name,
        partnerName,
        email,
        phone,
        expectedRevenue,
        probability: newStage?.defaultProbability ?? 20,
        stage: 'new',
        stageId: newStage?.id || null,
        leadScore: Math.min(98, score),
        priority: score >= 75 ? 2 : 1,
        source,
        startDate: today,
      })
      importedCount += 1
    }

    if (importedCount === 0) {
      session.flash(
        'error',
        'Geçerli aday satırı bulunamadı. Örnek format: Başlık, Firma, E-posta, Telefon, Bütçe'
      )
    } else {
      session.flash(
        'success',
        `${importedCount} adet aday müşteri başarıyla içe aktarıldı ve skorlandı.`
      )
    }
    return response.redirect('/crm/leads')
  }

  /**
   * POST /crm/web-lead — Harici Web Formu / Landing Page JSON Webhook Ucu
   */
  async webLeadWebhook({ request, response }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name || name.length < 2) {
      return response.status(422).json({
        success: false,
        error: 'name alanı en az 2 karakter olmalıdır.',
      })
    }

    const partnerName =
      String(request.input('company', request.input('partner_name', ''))).trim() || null
    const email = String(request.input('email', '')).trim() || null
    const phone = String(request.input('phone', '')).trim() || null
    const expectedRevenue = Math.max(
      0,
      roundMoney(Number(request.input('budget', request.input('expected_revenue', 0))) || 0)
    )
    const rawSource = String(request.input('source', 'website')).trim()
    const source = isCrmLeadSource(rawSource) ? rawSource : 'website'

    let score = 40
    if (email) score += 15
    if (phone) score += 15
    if (partnerName) score += 10
    if (expectedRevenue >= 100000) score += 15

    const newStage = await crmService.resolveStage('new')
    const code = await crmService.generateOpportunityCode()

    const lead = await CrmLead.create({
      recordType: 'lead',
      code,
      name,
      partnerName,
      email,
      phone,
      expectedRevenue,
      probability: newStage?.defaultProbability ?? 20,
      stage: 'new',
      stageId: newStage?.id || null,
      leadScore: Math.min(98, score),
      priority: score >= 75 ? 2 : 1,
      source,
      startDate: new Date().toISOString().split('T')[0],
      notes: String(request.input('notes', '')).trim() || 'Web-to-Lead Webhook üzerinden alındı.',
    })

    await audit.log({
      module: 'crm',
      action: 'Web-to-Lead Alındı',
      summary: `Harici web formu üzerinden aday kaydedildi: ${lead.name} (${lead.displayCode})`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    return response.status(201).json({
      success: true,
      leadId: lead.id,
      code: lead.displayCode,
      score: lead.leadScore,
    })
  }

  /**
   * POST /crm/leads/:id/discard — Adayı Reddet / Sil
   */
  async discardLead({ params, response, session }: HttpContext) {
    const lead = await CrmLead.find(params.id)
    if (lead && lead.recordType === 'lead') {
      const title = lead.name
      await lead.delete()
      session.flash('info', `"${title}" aday havuzundan kaldırıldı.`)
    }
    return response.redirect('/crm/leads')
  }

  /**
   * GET /crm/activities — Odoo CRM Aktivitelerim (Merkezi Takip & Görev Merkezi)
   */
  async activities({ request, view }: HttpContext) {
    const statusFilter = String(request.input('status', 'open') || 'open').trim()
    const typeFilter = String(request.input('type', 'all') || 'all').trim()

    let query = CrmActivity.query()
      .preload('lead')
      .orderBy('is_completed', 'asc')
      .orderBy('due_date', 'asc')
      .orderBy('id', 'desc')

    if (statusFilter === 'open') query = query.where('is_completed', false)
    else if (statusFilter === 'completed') query = query.where('is_completed', true)

    if (typeFilter !== 'all') query = query.where('type', typeFilter)

    const [activities, allOpen] = await Promise.all([
      query,
      CrmActivity.query().where('is_completed', false),
    ])

    const today = new Date().toISOString().split('T')[0]
    let overdueCount = 0
    let todayCount = 0
    let upcomingCount = 0

    for (const a of allOpen) {
      if (!a.dueDate) {
        upcomingCount += 1
      } else if (a.dueDate < today) {
        overdueCount += 1
      } else if (a.dueDate === today) {
        todayCount += 1
      } else {
        upcomingCount += 1
      }
    }

    return view.render('crm::activities_hub', {
      activities,
      activityTypes: Object.values(CRM_ACTIVITY_TYPES),
      statusFilter,
      typeFilter,
      today,
      summary: {
        overdueCount,
        todayCount,
        upcomingCount,
        totalOpen: allOpen.length,
      },
    })
  }

  /**
   * GET /crm/teams — Odoo CRM Satış Ekipleri (Sales Teams & Quota Dashboard)
   */
  async teams({ view }: HttpContext) {
    const [teams, opportunities] = await Promise.all([
      CrmTeam.query().where('is_active', true).orderBy('id', 'asc'),
      CrmLead.query().where('record_type', 'opportunity'),
    ])

    const teamCards = teams.map((team) => {
      const teamOpps = opportunities.filter((o) => o.teamId === team.id)
      const openOpps = teamOpps.filter((o) => o.stage !== 'won' && o.stage !== 'lost')
      const wonOpps = teamOpps.filter((o) => o.stage === 'won')

      const openRevenue = roundMoney(
        openOpps.reduce((sum, o) => sum + (Number(o.expectedRevenue) || 0), 0)
      )
      const wonRevenue = roundMoney(
        wonOpps.reduce((sum, o) => sum + (Number(o.expectedRevenue) || 0), 0)
      )
      const target = Number(team.monthlyTarget) || 0
      const targetPct = target > 0 ? Math.min(100, Math.round((wonRevenue / target) * 100)) : 0

      return {
        team,
        openCount: openOpps.length,
        wonCount: wonOpps.length,
        openRevenue,
        wonRevenue,
        targetPct,
      }
    })

    return view.render('crm::teams', {
      teamCards,
    })
  }

  /**
   * POST /crm/teams — Yeni Satış Ekibi Ekle
   */
  async storeTeam({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Ekip adı zorunludur.')
      return response.redirect('/crm/teams')
    }

    const baseCode = slugifyCode(name) || `TEAM-${Date.now().toString().slice(-4)}`
    const existing = await CrmTeam.findBy('code', baseCode)
    const code = existing ? `${baseCode}-${Date.now().toString().slice(-3)}` : baseCode

    await CrmTeam.create({
      code,
      name,
      leaderName: String(request.input('leader_name', '')).trim() || null,
      monthlyTarget: Math.max(0, roundMoney(Number(request.input('monthly_target')) || 250000)),
      colorToken: String(request.input('color_token', 'brand')).trim() || 'brand',
      isActive: true,
    })

    session.flash('success', `"${name}" satış ekibi oluşturuldu.`)
    return response.redirect('/crm/teams')
  }

  /**
   * POST /crm/teams/:id/delete — Satış Ekibini Devre Dışı Bırak
   */
  async destroyTeam({ params, response, session }: HttpContext) {
    const team = await CrmTeam.find(params.id)
    if (team) {
      team.isActive = false
      await team.save()
      session.flash('info', `"${team.name}" satış ekibi devre dışı bırakıldı.`)
    }
    return response.redirect('/crm/teams')
  }
}
