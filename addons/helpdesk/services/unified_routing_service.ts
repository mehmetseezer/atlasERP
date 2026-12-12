import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import CsmQueue, { type CsmRoutingStrategy } from '../models/csm_queue.ts'
import CsmQueueMember from '../models/csm_queue_member.ts'
import CsmAgentProfile from '../models/csm_agent_profile.ts'
import CsmRoutingRule, { type CsmRequiredSkill } from '../models/csm_routing_rule.ts'
import CsmRoutingDecision from '../models/csm_routing_decision.ts'
import agentPresenceService from './agent_presence_service.ts'
import csmEventService from './csm_event_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export interface CandidateEvaluation {
  agentId: number
  displayName: string
  presenceStatus: string
  currentWorkload: number
  maxCapacity: number
  eligible: boolean
  rejectionReasons: string[]
  skillMatchPct: number
  matchedSkills: string[]
  missingSkills: string[]
  scoreBreakdown: {
    skillScore: number
    workloadScore: number
    idleScore: number
    priorityScore: number
    totalScore: number
  }
}

export interface RouteWorkItemOptions {
  companyId: number
  workItemId: number
  idempotencyKey?: string
  overrideQueueId?: number
  overrideStrategy?: CsmRoutingStrategy
  requiredSkills?: CsmRequiredSkill[]
  allowReassign?: boolean
}

export class UnifiedRoutingService {
  /**
   * 11-Step Deterministic & Explainable Unified Routing Pipeline.
   * Safe under concurrent routing requests and idempotent via `idempotencyKey`.
   */
  async routeWorkItem(options: RouteWorkItemOptions): Promise<CsmRoutingDecision> {
    const idempotencyKey =
      options.idempotencyKey?.trim() ||
      `route-${options.companyId}-${options.workItemId}-${randomUUID()}`

    // Idempotency check: return existing decision if already processed
    const existingDecision = await CsmRoutingDecision.query()
      .where('company_id', options.companyId)
      .where('idempotency_key', idempotencyKey)
      .preload('selectedAgent')
      .preload('queue')
      .first()
    if (existingDecision) {
      return existingDecision
    }

    const result = await db.transaction(async (trx) => {
      // 1 & 2. Load scoped Work Item
      const item = await HelpdeskTicket.query({ client: trx })
        .where('id', options.workItemId)
        .where('company_id', options.companyId)
        .firstOrFail()

      if (item.lifecycleStatus === 'merged') {
        throw new Error('Birleştirilmiş bir kayıt yönlendirilemez.')
      }

      // Prevent silent double-assignment unless explicitly reassigning
      if (item.assignedAgentId && !options.allowReassign) {
        const already = await CsmRoutingDecision.query({ client: trx })
          .where('company_id', options.companyId)
          .where('work_item_id', item.id)
          .orderBy('id', 'desc')
          .first()
        if (already) return { decision: already, item, assignedAgent: null }
      }

      // 3 & 4. Resolve matching routing rule & target queue
      const rules = await CsmRoutingRule.query({ client: trx })
        .where('company_id', options.companyId)
        .where('is_active', true)
        .orderBy('priority_order', 'asc')

      const matchedRule =
        rules.find((r) => {
          if (r.workItemType && r.workItemType !== item.workItemType) return false
          if (r.matchCategory && r.matchCategory !== item.category) return false
          if (r.matchPriority && r.matchPriority !== item.priority) return false
          if (r.matchChannel && r.matchChannel !== item.channel) return false
          return true
        }) || null

      const targetQueueId =
        options.overrideQueueId || matchedRule?.targetQueueId || item.queueId || null

      let queue: CsmQueue | null = null
      if (targetQueueId) {
        queue = await CsmQueue.query({ client: trx })
          .where('id', targetQueueId)
          .where('company_id', options.companyId)
          .where('is_active', true)
          .first()
      }
      if (!queue) {
        queue = await CsmQueue.query({ client: trx })
          .where('company_id', options.companyId)
          .where('is_active', true)
          .orderBy('id', 'asc')
          .first()
      }

      const strategy: CsmRoutingStrategy =
        options.overrideStrategy ||
        matchedRule?.strategy ||
        queue?.routingStrategy ||
        'least_workload'
      const requiredSkills: CsmRequiredSkill[] =
        options.requiredSkills || matchedRule?.requiredSkills || []
      const weights = matchedRule?.weights || { skill: 50, workload: 30, idle: 15, priority: 5 }

      if (!queue) {
        const decision = await CsmRoutingDecision.create(
          {
            companyId: options.companyId,
            workItemId: item.id,
            idempotencyKey,
            queueId: null,
            routingRuleId: matchedRule?.id || null,
            routingRuleVersion: matchedRule?.version || null,
            strategyUsed: strategy,
            selectedAgentId: null,
            outcome: 'unassigned',
            candidatesJson: '[]',
            explanationSummary: 'Şirket için aktif bir kuyruk bulunamadığından atama yapılamadı.',
            decidedAt: DateTime.now(),
          },
          { client: trx }
        )
        return { decision, item, assignedAgent: null }
      }

      // Fetch active queue members & their agent profiles
      const members = await CsmQueueMember.query({ client: trx })
        .where('queue_id', queue.id)
        .where('company_id', options.companyId)
        .where('is_active', true)
        .preload('agent')
        .orderBy('id', 'asc')

      // 5, 6, 7, 8. Evaluate every candidate agent deterministically
      const evaluations: CandidateEvaluation[] = []
      const nowMs = DateTime.now().toMillis()
      const priorityBonus =
        item.priority === 'urgent'
          ? 100
          : item.priority === 'high'
            ? 75
            : item.priority === 'medium'
              ? 50
              : 25

      for (const m of members) {
        const agent = m.agent
        if (!agent) continue

        const rejectionReasons: string[] = []
        if (!agent.isActive) rejectionReasons.push('Temsilci profili pasif')
        if (!agent.isEligible) rejectionReasons.push('Otomatik atamaya uygun değil')
        if (agent.presenceStatus !== 'available') {
          rejectionReasons.push(`Müsaitlik durumu uygun değil (${agent.presenceStatus})`)
        }
        if (agent.currentWorkload >= agent.maxCapacity) {
          rejectionReasons.push(`Kapasite dolu (${agent.currentWorkload}/${agent.maxCapacity})`)
        }

        // Skill matching
        const agentSkills = agent.skills
        const matchedSkills: string[] = []
        const missingSkills: string[] = []
        let skillPoints = 0

        if (requiredSkills.length > 0) {
          for (const req of requiredSkills) {
            const found = agentSkills.find((s) => s.name.toLowerCase() === req.name.toLowerCase())
            if (found && found.level >= req.minLevel) {
              matchedSkills.push(`${req.name} (L${found.level})`)
              skillPoints += 1
            } else if (found) {
              matchedSkills.push(`${req.name} (L${found.level}<L${req.minLevel})`)
              skillPoints += 0.5
              missingSkills.push(`${req.name}>=L${req.minLevel}`)
            } else {
              missingSkills.push(`${req.name}>=L${req.minLevel}`)
            }
          }
        }
        const skillMatchPct =
          requiredSkills.length === 0
            ? 100
            : Math.round((skillPoints / requiredSkills.length) * 100)

        if (strategy === 'skill_based' && requiredSkills.length > 0 && skillMatchPct === 0) {
          rejectionReasons.push('Gerekli yetkinlik eşleşmedi')
        }

        const workloadScore =
          agent.maxCapacity > 0
            ? Math.max(
                0,
                Math.round(((agent.maxCapacity - agent.currentWorkload) / agent.maxCapacity) * 100)
              )
            : 0
        const idleMinutes = agent.lastAssignedAt
          ? Math.min(1440, Math.max(0, (nowMs - agent.lastAssignedAt.toMillis()) / 60000))
          : 1440
        const idleScore = Math.round((idleMinutes / 1440) * 100)

        const totalWeight = Math.max(
          1,
          weights.skill + weights.workload + weights.idle + weights.priority
        )
        const totalScore = Number(
          (
            (skillMatchPct * weights.skill +
              workloadScore * weights.workload +
              idleScore * weights.idle +
              priorityBonus * weights.priority) /
            totalWeight
          ).toFixed(2)
        )

        evaluations.push({
          agentId: agent.id,
          displayName: agent.displayName,
          presenceStatus: agent.presenceStatus,
          currentWorkload: agent.currentWorkload,
          maxCapacity: agent.maxCapacity,
          eligible: rejectionReasons.length === 0,
          rejectionReasons,
          skillMatchPct,
          matchedSkills,
          missingSkills,
          scoreBreakdown: {
            skillScore: skillMatchPct,
            workloadScore,
            idleScore,
            priorityScore: priorityBonus,
            totalScore,
          },
        })
      }

      // 9. Rank eligible candidates based on strategy
      const eligible = evaluations.filter((e) => e.eligible)
      let orderedEligible = [...eligible]

      if (strategy === 'manual') {
        orderedEligible = []
      } else if (strategy === 'round_robin' && eligible.length > 0) {
        const startIdx = queue.roundRobinCursor % eligible.length
        orderedEligible = [...eligible.slice(startIdx), ...eligible.slice(0, startIdx)]
      } else if (strategy === 'least_workload') {
        orderedEligible.sort(
          (a, b) =>
            a.currentWorkload - b.currentWorkload ||
            b.scoreBreakdown.idleScore - a.scoreBreakdown.idleScore
        )
      } else if (strategy === 'skill_based') {
        orderedEligible.sort(
          (a, b) => b.skillMatchPct - a.skillMatchPct || a.currentWorkload - b.currentWorkload
        )
      } else if (strategy === 'longest_idle') {
        orderedEligible.sort(
          (a, b) =>
            b.scoreBreakdown.idleScore - a.scoreBreakdown.idleScore ||
            a.currentWorkload - b.currentWorkload
        )
      } else {
        // weighted_score & priority_based
        orderedEligible.sort(
          (a, b) =>
            b.scoreBreakdown.totalScore - a.scoreBreakdown.totalScore ||
            a.currentWorkload - b.currentWorkload
        )
      }

      // 10. Atomically assign to first candidate whose capacity reserve succeeds
      let selectedEval: CandidateEvaluation | null = null
      let selectedAgent: CsmAgentProfile | null = null

      for (const candidate of orderedEligible) {
        const reserved = await agentPresenceService.tryReserveCapacity(
          candidate.agentId,
          options.companyId,
          trx
        )
        if (!reserved) {
          candidate.eligible = false
          candidate.rejectionReasons.push('Eşzamanlı kapasite rezervasyonu başarısız')
          continue
        }

        // Atomic conditional update on work item to prevent double assignment
        const claimQuery = db
          .from('helpdesk_tickets')
          .useTransaction(trx)
          .where('id', item.id)
          .where('company_id', options.companyId)
        if (!options.allowReassign) {
          claimQuery.whereNull('assigned_agent_id')
        }

        const claimed = await claimQuery.update({
          queue_id: queue.id,
          assigned_agent_id: candidate.agentId,
          assigned_to: candidate.displayName,
          routing_status: 'routed',
        })

        if (Number(claimed || 0) === 0) {
          // Roll back reserved capacity if another worker already claimed this work item
          await agentPresenceService.releaseCapacity(candidate.agentId, options.companyId, trx)
          throw new Error('Kayıt eşzamanlı bir yönlendirme tarafından zaten atandı.')
        }

        // Release old agent capacity if reassigning
        if (
          options.allowReassign &&
          item.assignedAgentId &&
          item.assignedAgentId !== candidate.agentId
        ) {
          await agentPresenceService.releaseCapacity(item.assignedAgentId, options.companyId, trx)
        }

        if (strategy === 'round_robin') {
          queue.roundRobinCursor = Number(queue.roundRobinCursor || 0) + 1
          queue.useTransaction(trx)
          await queue.save()
        }

        selectedEval = candidate
        selectedAgent = await CsmAgentProfile.query({ client: trx })
          .where('id', candidate.agentId)
          .first()
        break
      }

      // Fallback queue handling if no eligible agent found
      let finalQueueId = queue.id
      let outcome: 'assigned' | 'fallback_queued' | 'unassigned' = 'unassigned'
      let explanation = ''

      if (selectedEval && selectedAgent) {
        outcome = 'assigned'
        explanation = `[${queue.code}] kuyruğunda "${strategy}" stratejisi ile ${selectedAgent.displayName} seçildi (Skor: ${selectedEval.scoreBreakdown.totalScore}, Yetkinlik: %${selectedEval.skillMatchPct}, Yük: ${selectedEval.currentWorkload}/${selectedEval.maxCapacity}).`
        await csmEventService.emit(
          'work_item.assigned',
          item.id,
          {
            workItemId: item.id,
            code: item.code,
            queueId: queue.id,
            agentId: selectedAgent.id,
            agentName: selectedAgent.displayName,
            strategy,
          },
          { companyId: options.companyId, trx }
        )
      } else if (queue.fallbackQueueId) {
        finalQueueId = queue.fallbackQueueId
        outcome = 'fallback_queued'
        await db
          .from('helpdesk_tickets')
          .useTransaction(trx)
          .where('id', item.id)
          .where('company_id', options.companyId)
          .update({
            queue_id: finalQueueId,
            routing_status: 'fallback',
          })
        explanation = `[${queue.code}] kuyruğunda uygun müsait temsilci bulunamadı (${evaluations.length} aday elendi); kayıt yedek kuyruğa (#${finalQueueId}) aktarıldı.`
      } else {
        await db
          .from('helpdesk_tickets')
          .useTransaction(trx)
          .where('id', item.id)
          .where('company_id', options.companyId)
          .update({
            queue_id: queue.id,
            routing_status: 'unrouted',
          })
        explanation = `[${queue.code}] kuyruğunda uygun müsait temsilci bulunamadı (${evaluations.length} aday değerlendirildi, tümü elendi).`
      }

      // 11. Persist full explainable routing decision
      const decision = await CsmRoutingDecision.create(
        {
          companyId: options.companyId,
          workItemId: item.id,
          idempotencyKey,
          queueId: finalQueueId,
          routingRuleId: matchedRule?.id || null,
          routingRuleVersion: matchedRule?.version || null,
          strategyUsed: strategy,
          selectedAgentId: selectedAgent?.id || null,
          outcome,
          candidatesJson: JSON.stringify(evaluations),
          explanationSummary: explanation,
          decidedAt: DateTime.now(),
        },
        { client: trx }
      )

      return { decision, item, assignedAgent: selectedAgent }
    })

    await audit.log({
      module: 'helpdesk',
      action: 'Unified Routing Kararı',
      entityType: 'csm_routing_decision',
      entityId: result.decision.id,
      summary: result.decision.explanationSummary,
    })

    return result.decision
  }

  /**
   * Authorized manual assignment / reassignment with atomic capacity handoff & decision log.
   */
  async manualAssign(
    workItemId: number,
    agentProfileId: number,
    companyId: number,
    actorName: string,
    options?: { forceOverride?: boolean }
  ): Promise<HelpdeskTicket> {
    const { item, agent, previousAgentId } = await db.transaction(async (trx) => {
      const ticket = await HelpdeskTicket.query({ client: trx })
        .where('id', workItemId)
        .where('company_id', companyId)
        .firstOrFail()

      if (ticket.lifecycleStatus === 'merged') {
        throw new Error('Birleştirilmiş bir kayıt atanamaz.')
      }

      const targetAgent = await CsmAgentProfile.query({ client: trx })
        .where('id', agentProfileId)
        .where('company_id', companyId)
        .where('is_active', true)
        .first()

      if (!targetAgent) {
        throw new Error('Hedef temsilci bulunamadı veya bu şirkete ait değil.')
      }

      if (targetAgent.presenceStatus === 'offline' && !options?.forceOverride) {
        throw new Error(
          `Çevrimdışı (offline) durumdaki "${targetAgent.displayName}" temsilcisine süpervizör onayı olmadan atama yapılamaz.`
        )
      }

      const prevAgentId = ticket.assignedAgentId
      if (prevAgentId && prevAgentId !== targetAgent.id) {
        await agentPresenceService.releaseCapacity(prevAgentId, companyId, trx)
      }

      if (prevAgentId !== targetAgent.id) {
        await db
          .from('csm_agent_profiles')
          .useTransaction(trx)
          .where('id', targetAgent.id)
          .where('company_id', companyId)
          .update({
            current_workload: db.raw('current_workload + 1'),
            last_assigned_at: DateTime.now().toSQL(),
          })
      }

      ticket.assignedAgentId = targetAgent.id
      ticket.assignedTo = targetAgent.displayName
      ticket.routingStatus = 'manual'
      ticket.useTransaction(trx)
      await ticket.save()

      await CsmRoutingDecision.create(
        {
          companyId,
          workItemId: ticket.id,
          idempotencyKey: `manual-${companyId}-${ticket.id}-${Date.now()}-${randomUUID().slice(0, 6)}`,
          queueId: ticket.queueId,
          routingRuleId: null,
          routingRuleVersion: null,
          strategyUsed: 'manual',
          selectedAgentId: targetAgent.id,
          outcome: 'manual',
          candidatesJson: JSON.stringify([
            {
              agentId: targetAgent.id,
              displayName: targetAgent.displayName,
              presenceStatus: targetAgent.presenceStatus,
              eligible: true,
              rejectionReasons: [],
            },
          ]),
          explanationSummary: `${actorName} tarafından manuel olarak ${targetAgent.displayName} temsilcisine atandı.`,
          decidedAt: DateTime.now(),
        },
        { client: trx }
      )

      await csmEventService.emit(
        prevAgentId ? 'work_item.reassigned' : 'work_item.assigned',
        ticket.id,
        {
          workItemId: ticket.id,
          code: ticket.code,
          previousAgentId: prevAgentId,
          agentId: targetAgent.id,
          agentName: targetAgent.displayName,
          actorName,
        },
        { companyId, trx }
      )

      return { item: ticket, agent: targetAgent, previousAgentId: prevAgentId }
    })

    await audit.log({
      module: 'helpdesk',
      action: previousAgentId ? 'Manuel Yeniden Atama' : 'Manuel Atama',
      entityType: 'helpdesk_ticket',
      entityId: item.id,
      summary: `[${item.code}] → ${agent.displayName} (${actorName})`,
    })

    return item
  }
}

export default new UnifiedRoutingService()
