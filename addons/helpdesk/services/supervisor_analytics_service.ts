import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import CsmQueue from '../models/csm_queue.ts'
import CsmAgentProfile from '../models/csm_agent_profile.ts'
import CsmSlaInstance from '../models/csm_sla_instance.ts'
import CsmOlaInstance from '../models/csm_ola_instance.ts'
import CsmRoutingDecision from '../models/csm_routing_decision.ts'

export class SupervisorAnalyticsService {
  /**
   * Computes live Supervisor Workspace metrics strictly from real database queries.
   */
  async getSnapshot(companyId: number) {
    const [queues, agents, openItems, slaAtRisk, slaBreached, olaBreached, recentDecisions] =
      await Promise.all([
        CsmQueue.query()
          .where('company_id', companyId)
          .preload('members', (m) => m.where('is_active', true))
          .orderBy('name', 'asc'),
        CsmAgentProfile.query()
          .where('company_id', companyId)
          .where('is_active', true)
          .orderBy('display_name', 'asc'),
        HelpdeskTicket.query()
          .where('company_id', companyId)
          .whereNotIn('lifecycle_status', ['resolved', 'closed', 'merged'])
          .preload('queue')
          .preload('assignedAgent')
          .orderBy('created_at', 'desc'),
        CsmSlaInstance.query()
          .where('company_id', companyId)
          .where('status', 'warning')
          .orderBy('target_at', 'asc')
          .limit(25),
        CsmSlaInstance.query()
          .where('company_id', companyId)
          .where('status', 'breached')
          .orderBy('breached_at', 'desc')
          .limit(25),
        CsmOlaInstance.query()
          .where('company_id', companyId)
          .where('status', 'breached')
          .orderBy('breached_at', 'desc')
          .limit(25),
        CsmRoutingDecision.query()
          .where('company_id', companyId)
          .preload('queue')
          .preload('selectedAgent')
          .orderBy('id', 'desc')
          .limit(20),
      ])

    const unassignedItems = openItems.filter((i) => !i.assignedAgentId)
    const availableAgents = agents.filter((a) => a.presenceStatus === 'available')
    const totalCapacity = agents.reduce((acc, a) => acc + Number(a.maxCapacity || 0), 0)
    const usedCapacity = agents.reduce((acc, a) => acc + Number(a.currentWorkload || 0), 0)
    const avgUtilizationPct =
      totalCapacity > 0 ? Math.min(100, Math.round((usedCapacity / totalCapacity) * 100)) : 0

    const queueWorkloads = queues.map((q) => {
      const count = openItems.filter((i) => i.queueId === q.id).length
      const unassigned = openItems.filter((i) => i.queueId === q.id && !i.assignedAgentId).length
      return {
        queue: q,
        activeItems: count,
        unassignedItems: unassigned,
        memberCount: q.members.length,
        utilizationPct:
          q.maxCapacity > 0 ? Math.min(100, Math.round((count / q.maxCapacity) * 100)) : 0,
      }
    })

    return {
      kpis: {
        openWorkItems: openItems.length,
        unassignedCount: unassignedItems.length,
        slaAtRiskCount: slaAtRisk.length,
        slaBreachedCount: slaBreached.length,
        olaBreachedCount: olaBreached.length,
        availableAgentsCount: availableAgents.length,
        totalAgentsCount: agents.length,
        avgUtilizationPct,
      },
      queueWorkloads,
      agents,
      unassignedItems: unassignedItems.slice(0, 20),
      slaAtRisk,
      slaBreached,
      olaBreached,
      recentDecisions,
    }
  }
}

export default new SupervisorAnalyticsService()
