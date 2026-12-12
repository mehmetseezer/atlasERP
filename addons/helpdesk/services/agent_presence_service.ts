import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import CsmAgentProfile, {
  type CsmAgentPresence,
  type CsmAgentSkill,
} from '../models/csm_agent_profile.ts'
import CsmAgentPresenceLog from '../models/csm_agent_presence_log.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export const VALID_PRESENCE_STATES: CsmAgentPresence[] = [
  'available',
  'busy',
  'away',
  'offline',
  'wrap_up',
]

export interface CreateAgentProfilePayload {
  companyId: number
  userId?: number | null
  employeeId?: number | null
  displayName: string
  email?: string | null
  department?: string | null
  team?: string | null
  skills?: CsmAgentSkill[]
  categories?: string[]
  products?: string[]
  languages?: string[]
  maxCapacity?: number
  presenceStatus?: CsmAgentPresence
  isEligible?: boolean
}

export class AgentPresenceService {
  async list(companyId: number) {
    return CsmAgentProfile.query()
      .where('company_id', companyId)
      .where('is_active', true)
      .orderBy('display_name', 'asc')
  }

  async create(payload: CreateAgentProfilePayload): Promise<CsmAgentProfile> {
    const displayName = payload.displayName.trim()
    if (!displayName) {
      throw new Error('Temsilci adı zorunludur.')
    }

    const presence: CsmAgentPresence = VALID_PRESENCE_STATES.includes(
      payload.presenceStatus || 'available'
    )
      ? payload.presenceStatus || 'available'
      : 'available'

    const profile = await CsmAgentProfile.create({
      companyId: payload.companyId,
      userId: payload.userId || null,
      employeeId: payload.employeeId || null,
      displayName,
      email: payload.email?.trim() || null,
      department: payload.department?.trim() || null,
      team: payload.team?.trim() || null,
      skillsJson: JSON.stringify(payload.skills || []),
      categoriesJson: JSON.stringify(payload.categories || []),
      productsJson: JSON.stringify(payload.products || []),
      languagesJson: JSON.stringify(payload.languages || ['tr']),
      maxCapacity: Math.max(1, Number(payload.maxCapacity || 10)),
      currentWorkload: 0,
      presenceStatus: presence,
      presenceChangedAt: DateTime.now(),
      isEligible: payload.isEligible !== false,
      isActive: true,
    })

    await CsmAgentPresenceLog.create({
      companyId: payload.companyId,
      agentProfileId: profile.id,
      fromStatus: null,
      toStatus: presence,
      changedBy: 'Sistem',
      durationSeconds: 0,
      changedAt: DateTime.now(),
    })

    return profile
  }

  /**
   * Updates agent presence state independently of user login status.
   * Records exact duration spent in previous presence state.
   */
  async updatePresence(
    agentProfileId: number,
    companyId: number,
    toStatus: CsmAgentPresence,
    changedBy: string
  ): Promise<CsmAgentProfile> {
    if (!VALID_PRESENCE_STATES.includes(toStatus)) {
      throw new Error(`Geçersiz temsilci durumu: "${String(toStatus)}".`)
    }

    const { profile, fromStatus } = await db.transaction(async (trx) => {
      const agent = await CsmAgentProfile.query({ client: trx })
        .where('id', agentProfileId)
        .where('company_id', companyId)
        .firstOrFail()

      const prev = agent.presenceStatus
      const now = DateTime.now()
      const durationSeconds = agent.presenceChangedAt
        ? Math.max(0, Math.round(now.diff(agent.presenceChangedAt, 'seconds').seconds))
        : 0

      agent.presenceStatus = toStatus
      agent.presenceChangedAt = now
      agent.useTransaction(trx)
      await agent.save()

      await CsmAgentPresenceLog.create(
        {
          companyId,
          agentProfileId: agent.id,
          fromStatus: prev,
          toStatus,
          changedBy,
          durationSeconds,
          changedAt: now,
        },
        { client: trx }
      )

      return { profile: agent, fromStatus: prev }
    })

    await audit.log({
      module: 'helpdesk',
      action: 'Temsilci Müsaitlik Değişimi',
      entityType: 'csm_agent_profile',
      entityId: profile.id,
      summary: `${profile.displayName}: ${fromStatus} → ${toStatus} (${changedBy})`,
    })

    return profile
  }

  /**
   * Atomically reserves 1 unit of capacity inside an active transaction ONLY if
   * the agent is active, eligible, available, and strictly below max_capacity.
   */
  async tryReserveCapacity(
    agentProfileId: number,
    companyId: number,
    trx: unknown
  ): Promise<boolean> {
    const nowSql = DateTime.now().toSQL()
    const res = await db
      .from('csm_agent_profiles')
      .useTransaction(trx as never)
      .where('id', agentProfileId)
      .where('company_id', companyId)
      .where('is_active', true)
      .where('is_eligible', true)
      .where('presence_status', 'available')
      .whereRaw('current_workload < max_capacity')
      .update({
        current_workload: db.raw('current_workload + 1'),
        last_assigned_at: nowSql,
      })

    return Number(res || 0) > 0
  }

  /**
   * Releases 1 unit of workload capacity safely (never drops below 0).
   */
  async releaseCapacity(agentProfileId: number, companyId: number, trx?: unknown): Promise<void> {
    const query = db
      .from('csm_agent_profiles')
      .where('id', agentProfileId)
      .where('company_id', companyId)
      .where('current_workload', '>', 0)

    if (trx) {
      query.useTransaction(trx as never)
    }

    await query.update({
      current_workload: db.raw('current_workload - 1'),
    })
  }
}

export default new AgentPresenceService()
