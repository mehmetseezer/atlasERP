import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import CsmQueue, { type CsmQueueType, type CsmRoutingStrategy } from '../models/csm_queue.ts'
import CsmQueueMember, { type CsmQueueMemberRole } from '../models/csm_queue_member.ts'
import CsmQueueTransfer from '../models/csm_queue_transfer.ts'
import CsmAgentProfile from '../models/csm_agent_profile.ts'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import csmEventService from './csm_event_service.ts'
import olaEngineService from './ola_engine_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { AuthorizationDeniedError } from '../../../app/core/security/errors.ts'

export interface CreateQueuePayload {
  companyId: number
  code: string
  name: string
  description?: string | null
  queueType?: CsmQueueType
  department?: string | null
  maxCapacity?: number
  defaultPriority?: string
  supportedTypes?: string[]
  routingStrategy?: CsmRoutingStrategy
  fallbackQueueId?: number | null
}

export class QueueService {
  async list(companyId: number, options?: { activeOnly?: boolean }) {
    let q = CsmQueue.query()
      .where('company_id', companyId)
      .preload('members', (mq) => mq.where('is_active', true).preload('agent'))
      .orderBy('name', 'asc')

    if (options?.activeOnly) {
      q = q.where('is_active', true)
    }
    return q
  }

  async create(payload: CreateQueuePayload): Promise<CsmQueue> {
    const code = payload.code.trim().toUpperCase()
    const name = payload.name.trim()
    if (!code || !name) {
      throw new Error('Kuyruk kodu ve adı zorunludur.')
    }

    if (payload.fallbackQueueId) {
      const fb = await CsmQueue.query()
        .where('id', payload.fallbackQueueId)
        .where('company_id', payload.companyId)
        .first()
      if (!fb) {
        throw new Error('Yedek (fallback) kuyruk bulunamadı veya farklı şirkete ait.')
      }
    }

    const queue = await CsmQueue.create({
      companyId: payload.companyId,
      code,
      name,
      description: payload.description?.trim() || null,
      queueType: payload.queueType || 'public',
      department: payload.department?.trim() || null,
      isActive: true,
      maxCapacity: Math.max(1, Number(payload.maxCapacity || 100)),
      defaultPriority: payload.defaultPriority || 'medium',
      supportedTypesJson: JSON.stringify(payload.supportedTypes || ['case', 'ticket']),
      routingStrategy: payload.routingStrategy || 'least_workload',
      fallbackQueueId: payload.fallbackQueueId || null,
      roundRobinCursor: 0,
    })

    await audit.log({
      module: 'helpdesk',
      action: 'Kuyruk Oluşturuldu',
      entityType: 'csm_queue',
      entityId: queue.id,
      summary: `[${queue.code}] ${queue.name} (${queue.queueType})`,
    })

    return queue
  }

  async toggleActive(queueId: number, companyId: number, isActive: boolean): Promise<CsmQueue> {
    const queue = await CsmQueue.query()
      .where('id', queueId)
      .where('company_id', companyId)
      .firstOrFail()
    queue.isActive = isActive
    await queue.save()
    return queue
  }

  async addMember(
    queueId: number,
    agentProfileId: number,
    companyId: number,
    role: CsmQueueMemberRole = 'member'
  ): Promise<CsmQueueMember> {
    const queue = await CsmQueue.query()
      .where('id', queueId)
      .where('company_id', companyId)
      .firstOrFail()
    const agent = await CsmAgentProfile.query()
      .where('id', agentProfileId)
      .where('company_id', companyId)
      .firstOrFail()

    const existing = await CsmQueueMember.query()
      .where('queue_id', queue.id)
      .where('agent_profile_id', agent.id)
      .where('company_id', companyId)
      .where('is_active', true)
      .first()

    if (existing) {
      existing.role = role
      await existing.save()
      return existing
    }

    return CsmQueueMember.create({
      companyId,
      queueId: queue.id,
      agentProfileId: agent.id,
      role,
      isActive: true,
      joinedAt: DateTime.now(),
      leftAt: null,
    })
  }

  async removeMember(queueId: number, agentProfileId: number, companyId: number): Promise<void> {
    const member = await CsmQueueMember.query()
      .where('queue_id', queueId)
      .where('agent_profile_id', agentProfileId)
      .where('company_id', companyId)
      .where('is_active', true)
      .firstOrFail()

    member.isActive = false
    member.leftAt = DateTime.now()
    await member.save()
  }

  /**
   * Server-side private queue authorization.
   * For `queueType === 'private'`, only active queue members/supervisors (or explicit supervisor override) may access.
   */
  async assertQueueAccess(
    queueId: number,
    companyId: number,
    actor: { userId?: number | null; agentProfileId?: number | null; isSupervisor?: boolean }
  ): Promise<CsmQueue> {
    const queue = await CsmQueue.query()
      .where('id', queueId)
      .where('company_id', companyId)
      .firstOrFail()

    if (queue.queueType !== 'private' || actor.isSupervisor) {
      return queue
    }

    let agentId = actor.agentProfileId ?? null
    if (!agentId && actor.userId) {
      const profile = await CsmAgentProfile.query()
        .where('company_id', companyId)
        .where('user_id', actor.userId)
        .first()
      agentId = profile?.id ?? null
    }

    if (!agentId) {
      throw new AuthorizationDeniedError(
        `Özel kuyruk [${queue.code}] erişimi için aktif kuyruk üyeliği zorunludur.`
      )
    }

    const membership = await CsmQueueMember.query()
      .where('queue_id', queue.id)
      .where('company_id', companyId)
      .where('agent_profile_id', agentId)
      .where('is_active', true)
      .first()

    if (!membership) {
      throw new AuthorizationDeniedError(`Özel kuyruk [${queue.code}] erişim yetkiniz bulunmuyor.`)
    }

    return queue
  }

  async getActiveItemCount(queueId: number, companyId: number, trx?: unknown): Promise<number> {
    const query = trx ? HelpdeskTicket.query({ client: trx as never }) : HelpdeskTicket.query()
    const res = await query
      .where('company_id', companyId)
      .where('queue_id', queueId)
      .whereNotIn('lifecycle_status', ['resolved', 'closed', 'merged'])
      .count('* as total')
      .first()
    return Number((res as unknown as { $extras?: { total?: number } })?.$extras?.total ?? 0)
  }

  async transferWorkItem(
    workItemId: number,
    toQueueId: number,
    companyId: number,
    transferredBy: string,
    reason?: string | null
  ): Promise<{ workItem: HelpdeskTicket; transfer: CsmQueueTransfer }> {
    const result = await db.transaction(async (trx) => {
      const item = await HelpdeskTicket.query({ client: trx })
        .where('id', workItemId)
        .where('company_id', companyId)
        .firstOrFail()

      if (item.lifecycleStatus === 'merged') {
        throw new Error('Birleştirilmiş bir kayıt başka bir kuyruğa aktarılamaz.')
      }

      const targetQueue = await CsmQueue.query({ client: trx })
        .where('id', toQueueId)
        .where('company_id', companyId)
        .where('is_active', true)
        .first()

      if (!targetQueue) {
        throw new Error('Hedef kuyruk aktif değil veya bu şirkete ait değil.')
      }

      if (!targetQueue.supportedTypes.includes(item.workItemType || 'ticket')) {
        throw new Error(
          `Hedef kuyruk [${targetQueue.code}] "${item.workItemType}" kayıt tipini desteklemiyor.`
        )
      }

      const activeCount = await this.getActiveItemCount(targetQueue.id, companyId, trx)
      if (activeCount >= targetQueue.maxCapacity) {
        throw new Error(
          `Hedef kuyruk [${targetQueue.code}] maksimum kapasitesine (${targetQueue.maxCapacity}) ulaşmış.`
        )
      }

      const fromQueueId = item.queueId
      item.queueId = targetQueue.id
      item.useTransaction(trx)
      await item.save()

      const transfer = await CsmQueueTransfer.create(
        {
          companyId,
          workItemId: item.id,
          fromQueueId,
          toQueueId: targetQueue.id,
          transferredBy,
          reason: reason?.trim() || null,
        },
        { client: trx }
      )

      await csmEventService.emit(
        'work_item.queue_changed',
        item.id,
        {
          workItemId: item.id,
          code: item.code,
          fromQueueId,
          toQueueId: targetQueue.id,
          department: targetQueue.department,
          transferredBy,
        },
        { companyId, trx }
      )

      return { workItem: item, transfer, targetQueue }
    })

    // Start internal OLA tracking when transferred to a department/queue
    if (result.targetQueue.department) {
      await olaEngineService.startForDepartment(
        result.workItem.id,
        companyId,
        result.targetQueue.department,
        result.targetQueue.id
      )
    }

    await audit.log({
      module: 'helpdesk',
      action: 'Kuyruk Transferi',
      entityType: 'helpdesk_ticket',
      entityId: result.workItem.id,
      summary: `[${result.workItem.code}] → [${result.targetQueue.code}] kuyruğuna aktarıldı (${transferredBy}).`,
    })

    return { workItem: result.workItem, transfer: result.transfer }
  }
}

export default new QueueService()
