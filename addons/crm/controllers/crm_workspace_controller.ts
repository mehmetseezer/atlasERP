import type { HttpContext } from '@adonisjs/core/http'
import CrmLead from '../models/crm_lead.ts'
import CrmActivity from '../models/crm_activity.ts'
import CrmTeam from '../models/crm_team.ts'
import User from '#models/user'
import crmService from '../services/crm_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'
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
  async leads({ request, view }: HttpContext) {
    const sourceFilter = String(request.input('source', 'all') || 'all').trim()

    let query = CrmLead.query()
      .where('record_type', 'lead')
      .preload('team')
      .orderBy('lead_score', 'desc')
      .orderBy('id', 'desc')

    if (sourceFilter !== 'all') {
      query = query.where('source', sourceFilter)
    }

    const [leads, teams, users] = await Promise.all([
      query,
      CrmTeam.query().where('is_active', true).orderBy('id', 'asc'),
      User.query().orderBy('full_name', 'asc'),
    ])

    const highScoreCount = leads.filter((l) => (Number(l.leadScore) || 0) >= 70).length
    const totalPotential = roundMoney(
      leads.reduce((sum, l) => sum + (Number(l.expectedRevenue) || 0), 0)
    )

    return view.render('crm::leads_inbox', {
      leads,
      teams,
      users,
      sources: Object.values(CRM_LEAD_SOURCES),
      sourceFilter,
      summary: {
        total: leads.length,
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
