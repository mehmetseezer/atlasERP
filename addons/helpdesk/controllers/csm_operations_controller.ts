import type { HttpContext } from '@adonisjs/core/http'
import Company from '../../base/models/company.ts'
import Contact from '../../contacts/models/contact.ts'
import CsmQueue, { type CsmQueueType, type CsmRoutingStrategy } from '../models/csm_queue.ts'
import type { CsmAgentPresence } from '../models/csm_agent_profile.ts'
import CsmRoutingRule from '../models/csm_routing_rule.ts'
import CsmRoutingDecision from '../models/csm_routing_decision.ts'
import CsmBusinessCalendar from '../models/csm_business_calendar.ts'
import CsmSlaPolicy from '../models/csm_sla_policy.ts'
import CsmOlaPolicy from '../models/csm_ola_policy.ts'
import type {
  CsmMissingEntitlementPolicy,
  CsmQuotaType,
  CsmSupportLevel,
} from '../models/csm_entitlement.ts'
import queueService from '../services/queue_service.ts'
import agentPresenceService from '../services/agent_presence_service.ts'
import unifiedRoutingService from '../services/unified_routing_service.ts'
import businessCalendarService from '../services/business_calendar_service.ts'
import slaEngineService from '../services/sla_engine_service.ts'
import entitlementService from '../services/entitlement_service.ts'
import supervisorAnalyticsService from '../services/supervisor_analytics_service.ts'
import { AuthorizationDeniedError } from '../../../app/core/security/errors.ts'

export default class CsmOperationsController {
  private async resolveCompanyId(ctx: HttpContext): Promise<number> {
    const user = (
      ctx.auth as { user?: { defaultCompanyId?: number | null; isSuperuser?: boolean } }
    )?.user
    const companyId =
      ctx.executionContext?.companyId ?? ctx.activeCompanyId ?? user?.defaultCompanyId ?? null

    if (companyId && !Number.isNaN(Number(companyId)) && Number(companyId) > 0) {
      return Number(companyId)
    }
    if (user?.isSuperuser) {
      const firstCompany = await Company.query().orderBy('id', 'asc').select('id').first()
      return firstCompany?.id ?? 1
    }
    throw new AuthorizationDeniedError('Aktif şirket bağlamı doğrulanamadı.')
  }

  private getActorName(ctx: HttpContext): string {
    const user = (ctx.auth as { user?: { fullName?: string; email?: string } })?.user
    return user?.fullName || user?.email || 'Yönetici'
  }

  // ── 1. Supervisor Workspace ────────────────────────────────────────────────
  async supervisor(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const snapshot = await supervisorAnalyticsService.getSnapshot(companyId)
    return ctx.view.render('helpdesk::supervisor', { snapshot })
  }

  // ── 2. Queues Management ───────────────────────────────────────────────────
  async queuesIndex(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const [queues, agents] = await Promise.all([
      queueService.list(companyId),
      agentPresenceService.list(companyId),
    ])
    return ctx.view.render('helpdesk::queues', { queues, agents })
  }

  async storeQueue(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { request, response, session } = ctx
    try {
      await queueService.create({
        companyId,
        code: String(request.input('code', '')),
        name: String(request.input('name', '')),
        description: request.input('description'),
        queueType: (request.input('queue_type') || 'public') as CsmQueueType,
        department: request.input('department'),
        maxCapacity: Number(request.input('max_capacity', 100)),
        routingStrategy: (request.input('routing_strategy') ||
          'least_workload') as CsmRoutingStrategy,
        fallbackQueueId: request.input('fallback_queue_id')
          ? Number(request.input('fallback_queue_id'))
          : null,
      })
      session.flash('success', 'Kuyruk oluşturuldu.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Kuyruk oluşturulamadı.')
    }
    return response.redirect('/helpdesk/queues')
  }

  async addQueueMember(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { params, request, response, session } = ctx
    try {
      await queueService.addMember(
        Number(params.queueId),
        Number(request.input('agent_profile_id')),
        companyId,
        request.input('role') === 'supervisor' ? 'supervisor' : 'member'
      )
      session.flash('success', 'Temsilci kuyruğa eklendi.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Üye eklenemedi.')
    }
    return response.redirect('/helpdesk/queues')
  }

  async removeQueueMember(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { params, response, session } = ctx
    try {
      await queueService.removeMember(Number(params.queueId), Number(params.agentId), companyId)
      session.flash('success', 'Temsilci kuyruktan çıkarıldı.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Üye çıkarılamadı.')
    }
    return response.redirect('/helpdesk/queues')
  }

  async transferQueue(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { params, request, response, session } = ctx
    try {
      await queueService.transferWorkItem(
        Number(params.id),
        Number(request.input('to_queue_id')),
        companyId,
        this.getActorName(ctx),
        request.input('reason')
      )
      session.flash('success', 'Kayıt hedef kuyruğa transfer edildi.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Kuyruk transferi başarısız.')
    }
    return response.redirect(`/helpdesk/${params.id}`)
  }

  // ── 3. Agents & Presence ───────────────────────────────────────────────────
  async agentsIndex(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const agents = await agentPresenceService.list(companyId)
    return ctx.view.render('helpdesk::agents', { agents })
  }

  async storeAgent(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { request, response, session } = ctx
    const rawSkills = String(request.input('skills_csv', ''))
    const skills = rawSkills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((token) => {
        const [name, lvl] = token.split(':')
        return { name: name.trim(), level: Math.min(5, Math.max(1, Number(lvl || 3))) }
      })

    try {
      await agentPresenceService.create({
        companyId,
        displayName: String(request.input('display_name', '')),
        email: request.input('email'),
        department: request.input('department'),
        team: request.input('team'),
        skills,
        maxCapacity: Number(request.input('max_capacity', 10)),
        presenceStatus: (request.input('presence_status') || 'available') as CsmAgentPresence,
      })
      session.flash('success', 'Temsilci profili oluşturuldu.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Temsilci oluşturulamadı.')
    }
    return response.redirect('/helpdesk/agents')
  }

  async updatePresence(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { params, request, response, session } = ctx
    try {
      await agentPresenceService.updatePresence(
        Number(params.agentId),
        companyId,
        String(request.input('presence_status', 'available')) as CsmAgentPresence,
        this.getActorName(ctx)
      )
      session.flash('success', 'Temsilci müsaitlik durumu güncellendi.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Durum güncellenemedi.')
    }
    return response.redirect('/helpdesk/agents')
  }

  // ── 4. Unified Routing Rules & Diagnostics ─────────────────────────────────
  async routingIndex(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const [rules, queues, decisions] = await Promise.all([
      CsmRoutingRule.query()
        .where('company_id', companyId)
        .preload('targetQueue')
        .orderBy('priority_order', 'asc'),
      CsmQueue.query()
        .where('company_id', companyId)
        .where('is_active', true)
        .orderBy('name', 'asc'),
      CsmRoutingDecision.query()
        .where('company_id', companyId)
        .preload('queue')
        .preload('selectedAgent')
        .orderBy('id', 'desc')
        .limit(30),
    ])
    return ctx.view.render('helpdesk::routing', { rules, queues, decisions })
  }

  async storeRoutingRule(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { request, response, session } = ctx
    const rawSkills = String(request.input('required_skills_csv', ''))
    const requiredSkills = rawSkills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((token) => {
        const [name, lvl] = token.split(':')
        return { name: name.trim(), minLevel: Math.min(5, Math.max(1, Number(lvl || 1))) }
      })

    try {
      const targetQueueId = Number(request.input('target_queue_id'))
      const ownedQueue = await CsmQueue.query()
        .where('id', targetQueueId)
        .where('company_id', companyId)
        .first()
      if (!ownedQueue) {
        throw new AuthorizationDeniedError('Hedef kuyruk bulunamadı veya bu şirkete ait değil.')
      }

      await CsmRoutingRule.create({
        companyId,
        name: String(request.input('name', '')).trim(),
        version: 1,
        priorityOrder: Number(request.input('priority_order', 100)),
        isActive: true,
        workItemType: request.input('work_item_type') || null,
        matchCategory: request.input('match_category') || null,
        matchPriority: request.input('match_priority') || null,
        matchChannel: request.input('match_channel') || null,
        requiredSkillsJson: JSON.stringify(requiredSkills),
        targetQueueId: ownedQueue.id,
        strategy: (request.input('strategy') || 'weighted_score') as CsmRoutingStrategy,
        weightsJson: JSON.stringify({ skill: 50, workload: 30, idle: 15, priority: 5 }),
      })
      session.flash('success', 'Yönlendirme kuralı kaydedildi.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Kural kaydedilemedi.')
    }
    return response.redirect('/helpdesk/routing')
  }

  async routeWorkItem(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { params, request, response, session } = ctx
    try {
      const decision = await unifiedRoutingService.routeWorkItem({
        companyId,
        workItemId: Number(params.id),
        overrideQueueId: request.input('queue_id') ? Number(request.input('queue_id')) : undefined,
        allowReassign: true,
      })
      session.flash('success', decision.explanationSummary)
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Otomatik yönlendirme başarısız.')
    }
    return response.redirect(`/helpdesk/${params.id}`)
  }

  async manualAssign(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { params, request, response, session } = ctx
    try {
      await unifiedRoutingService.manualAssign(
        Number(params.id),
        Number(request.input('agent_profile_id')),
        companyId,
        this.getActorName(ctx)
      )
      session.flash('success', 'Temsilci manuel olarak atandı.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Manuel atama başarısız.')
    }
    return response.redirect(`/helpdesk/${params.id}`)
  }

  // ── 5. SLA Pause/Resume & Policies ─────────────────────────────────────────
  async pauseSla(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { params, request, response, session } = ctx
    const count = await slaEngineService.pauseForWorkItem(
      Number(params.id),
      companyId,
      String(request.input('reason', 'Manuel duraklatma'))
    )
    session.flash('success', `${count} aktif SLA sayacı duraklatıldı.`)
    return response.redirect(`/helpdesk/${params.id}`)
  }

  async resumeSla(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { params, response, session } = ctx
    const count = await slaEngineService.resumeForWorkItem(Number(params.id), companyId)
    session.flash('success', `${count} SLA sayacı iş saati takvimine göre yeniden başlatıldı.`)
    return response.redirect(`/helpdesk/${params.id}`)
  }

  async storeSlaPolicy(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { request, response, session } = ctx
    const requestedCalId = request.input('calendar_id')
      ? Number(request.input('calendar_id'))
      : null
    let calendarId: number
    if (requestedCalId) {
      const ownedCal = await CsmBusinessCalendar.query()
        .where('id', requestedCalId)
        .where('company_id', companyId)
        .first()
      if (!ownedCal) {
        throw new AuthorizationDeniedError('Seçilen takvim bu şirkete ait değil.')
      }
      calendarId = ownedCal.id
    } else {
      const cal = await businessCalendarService.ensureDefaultCalendar(companyId)
      calendarId = cal.id
    }
    await CsmSlaPolicy.create({
      companyId,
      name: String(request.input('name', 'Yeni SLA Politikası')).trim(),
      calendarId,
      workItemType: request.input('work_item_type') || null,
      priority: request.input('priority') || null,
      firstResponseMinutes: Number(request.input('first_response_minutes', 60)),
      nextResponseMinutes: Number(request.input('next_response_minutes', 120)),
      resolutionMinutes: Number(request.input('resolution_minutes', 480)),
      assignmentMinutes: Number(request.input('assignment_minutes', 30)),
      warningThresholdPct: Number(request.input('warning_threshold_pct', 80)),
      escalationTarget: request.input('escalation_target') || null,
      isActive: true,
    })
    session.flash('success', 'İş saati bazlı SLA politikası oluşturuldu.')
    return response.redirect('/helpdesk/sla')
  }

  async storeOlaPolicy(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { request, response, session } = ctx
    const requestedCalId = request.input('calendar_id')
      ? Number(request.input('calendar_id'))
      : null
    let calendarId: number
    if (requestedCalId) {
      const ownedCal = await CsmBusinessCalendar.query()
        .where('id', requestedCalId)
        .where('company_id', companyId)
        .first()
      if (!ownedCal) {
        throw new AuthorizationDeniedError('Seçilen takvim bu şirkete ait değil.')
      }
      calendarId = ownedCal.id
    } else {
      const cal = await businessCalendarService.ensureDefaultCalendar(companyId)
      calendarId = cal.id
    }
    const requestedQueueId = request.input('queue_id') ? Number(request.input('queue_id')) : null
    if (requestedQueueId) {
      const ownedQ = await CsmQueue.query()
        .where('id', requestedQueueId)
        .where('company_id', companyId)
        .first()
      if (!ownedQ) {
        throw new AuthorizationDeniedError('Seçilen kuyruk bu şirkete ait değil.')
      }
    }
    await CsmOlaPolicy.create({
      companyId,
      name: String(request.input('name', 'Yeni OLA Politikası')).trim(),
      department: String(request.input('department', 'Teknik Destek')).trim(),
      queueId: requestedQueueId,
      calendarId,
      assignmentMinutes: Number(request.input('assignment_minutes', 30)),
      responseMinutes: Number(request.input('response_minutes', 60)),
      resolutionMinutes: Number(request.input('resolution_minutes', 240)),
      escalationDepartment: request.input('escalation_department') || null,
      isActive: true,
    })
    session.flash('success', 'İç departman OLA politikası oluşturuldu.')
    return response.redirect('/helpdesk/sla')
  }

  // ── 6. Entitlements & Service Contracts ────────────────────────────────────
  async entitlementsIndex(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const [entitlements, customers, calendars] = await Promise.all([
      entitlementService.list(companyId),
      Contact.query()
        .where('is_customer', true)
        .where((q) => q.where('company_id', companyId).orWhereNull('company_id'))
        .orderBy('name', 'asc'),
      CsmBusinessCalendar.query().where('company_id', companyId),
    ])
    return ctx.view.render('helpdesk::entitlements', { entitlements, customers, calendars })
  }

  async storeEntitlement(ctx: HttpContext) {
    const companyId = await this.resolveCompanyId(ctx)
    const { request, response, session } = ctx
    try {
      const customerId = Number(request.input('customer_id'))
      const ownedCustomer = await Contact.query()
        .where('id', customerId)
        .where((q) => q.where('company_id', companyId).orWhereNull('company_id'))
        .first()
      if (!ownedCustomer) {
        throw new AuthorizationDeniedError('Seçilen müşteri kaydı bu şirkete ait değil.')
      }
      await entitlementService.create({
        companyId,
        code: String(request.input('code', '')),
        name: String(request.input('name', '')),
        customerId: ownedCustomer.id,
        contractNumber: request.input('contract_number'),
        startDate: String(request.input('start_date', '2026-01-01')),
        endDate: String(request.input('end_date', '2026-12-31')),
        supportLevel: (request.input('support_level') || 'standard') as CsmSupportLevel,
        quotaType: (request.input('quota_type') || 'cases') as CsmQuotaType,
        totalQuota: Number(request.input('total_quota', 10)),
        missingPolicy: (request.input('missing_policy') || 'warn') as CsmMissingEntitlementPolicy,
      })
      session.flash('success', 'Hizmet sözleşmesi ve hak ediş (Entitlement) oluşturuldu.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Sözleşme oluşturulamadı.')
    }
    return response.redirect('/helpdesk/entitlements')
  }
}
