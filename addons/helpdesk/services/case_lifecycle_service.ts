import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import HelpdeskTicket, { type CsmLifecycleStatus } from '../models/helpdesk_ticket.ts'
import HelpdeskStage from '../models/helpdesk_stage.ts'
import CsmCaseProfile, { type CsmBpfStage } from '../models/csm_case_profile.ts'
import agentPresenceService from './agent_presence_service.ts'
import slaEngineService from './sla_engine_service.ts'
import csmEventService from './csm_event_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export const CSM_LIFECYCLE_META: Record<
  CsmLifecycleStatus,
  { label: string; badgeColor: string; bpf: CsmBpfStage }
> = {
  new: { label: 'Yeni', badgeColor: 'blue', bpf: 'identify' },
  open: { label: 'Açık', badgeColor: 'blue', bpf: 'identify' },
  in_progress: { label: 'İnceleniyor', badgeColor: 'indigo', bpf: 'research' },
  pending_customer: { label: 'Müşteri Bekleniyor', badgeColor: 'amber', bpf: 'research' },
  pending_internal: { label: 'İç Ekip Bekleniyor', badgeColor: 'amber', bpf: 'research' },
  on_hold: { label: 'Beklemede', badgeColor: 'neutral', bpf: 'research' },
  resolved: { label: 'Çözüldü', badgeColor: 'emerald', bpf: 'resolve' },
  closed: { label: 'Kapandı', badgeColor: 'neutral', bpf: 'resolve' },
  merged: { label: 'Birleştirildi', badgeColor: 'purple', bpf: 'resolve' },
}

const ALLOWED_TRANSITIONS: Record<CsmLifecycleStatus, CsmLifecycleStatus[]> = {
  new: ['open', 'in_progress', 'pending_customer', 'pending_internal', 'on_hold', 'resolved'],
  open: ['in_progress', 'pending_customer', 'pending_internal', 'on_hold', 'resolved'],
  in_progress: ['pending_customer', 'pending_internal', 'on_hold', 'resolved'],
  pending_customer: ['in_progress', 'on_hold', 'resolved'],
  pending_internal: ['in_progress', 'on_hold', 'resolved'],
  on_hold: ['in_progress', 'open', 'resolved'],
  resolved: ['closed', 'in_progress'],
  closed: ['open'],
  merged: [],
}

export class CaseLifecycleService {
  static canTransition(from: CsmLifecycleStatus, to: CsmLifecycleStatus): boolean {
    if (from === to) return true
    return (ALLOWED_TRANSITIONS[from] || []).includes(to)
  }

  static getAllowedNext(
    current: CsmLifecycleStatus
  ): { status: CsmLifecycleStatus; label: string }[] {
    return (ALLOWED_TRANSITIONS[current] || []).map((st) => ({
      status: st,
      label: CSM_LIFECYCLE_META[st].label,
    }))
  }

  async transition(
    workItemId: number,
    companyId: number,
    targetStatus: CsmLifecycleStatus,
    options?: {
      resolutionCode?: string | null
      rootCause?: string | null
      resolutionNotes?: string | null
    }
  ): Promise<HelpdeskTicket> {
    if (!CSM_LIFECYCLE_META[targetStatus]) {
      throw new Error(`Geçersiz yaşam döngüsü durumu: "${String(targetStatus)}".`)
    }

    const { item, current } = await db.transaction(async (trx) => {
      const record = await HelpdeskTicket.query({ client: trx })
        .where('id', workItemId)
        .where('company_id', companyId)
        .preload('caseProfile')
        .firstOrFail()

      const cur = (record.lifecycleStatus || 'new') as CsmLifecycleStatus
      if (cur === 'merged') {
        throw new Error('Birleştirilmiş bir kayıt üzerinde durum değişikliği yapılamaz.')
      }
      if (!CaseLifecycleService.canTransition(cur, targetStatus)) {
        const fromLbl = CSM_LIFECYCLE_META[cur]?.label || cur
        const toLbl = CSM_LIFECYCLE_META[targetStatus]?.label || targetStatus
        throw new Error(`"${fromLbl}" durumundan doğrudan "${toLbl}" durumuna geçilemez.`)
      }

      // Parent/Child lifecycle consistency: block closing a parent while open child cases exist
      if (targetStatus === 'closed') {
        const openChild = await HelpdeskTicket.query({ client: trx })
          .where('parent_id', record.id)
          .where('company_id', companyId)
          .whereNotIn('lifecycle_status', ['resolved', 'closed', 'merged'])
          .first()
        if (openChild) {
          throw new Error(`Açık alt vaka [${openChild.code}] tamamlanmadan ana vaka kapatılamaz.`)
        }
      }

      // Reopening from resolved/closed increments reopenCount
      let reopenCount = Number(record.reopenCount || 0)
      let resolvedAt = record.resolvedAt
      let closedAt = record.closedAt
      let stageId = record.stageId
      let resolutionNotes = record.resolutionNotes

      if (
        (cur === 'resolved' || cur === 'closed') &&
        (targetStatus === 'open' || targetStatus === 'in_progress')
      ) {
        reopenCount += 1
        resolvedAt = null
        closedAt = null
      }

      if (targetStatus === 'resolved') {
        resolvedAt = DateTime.now()
        if (options?.resolutionNotes !== undefined) {
          resolutionNotes = options.resolutionNotes
        }
        const closeStage = await HelpdeskStage.query({ client: trx })
          .where('is_close_stage', true)
          .orderBy('sequence', 'asc')
          .first()
        if (closeStage) stageId = closeStage.id
      } else if (targetStatus === 'closed') {
        closedAt = DateTime.now()
        if (!resolvedAt) resolvedAt = DateTime.now()
      }

      // Optimistic concurrency guard: ensure lifecycle_status has not changed concurrently
      const updatedRes = await HelpdeskTicket.query({ client: trx })
        .where('id', record.id)
        .where('company_id', companyId)
        .where('lifecycle_status', cur)
        .update({
          lifecycle_status: targetStatus,
          reopen_count: reopenCount,
          resolved_at: resolvedAt ? resolvedAt.toSQL() : null,
          closed_at: closedAt ? closedAt.toSQL() : null,
          stage_id: stageId,
          resolution_notes: resolutionNotes,
        })

      const updatedCount = Array.isArray(updatedRes)
        ? Number(updatedRes[0] || 0)
        : Number(updatedRes || 0)
      if (updatedCount === 0) {
        throw new Error('Kayıt eşzamanlı bir işlem tarafından güncellendi, lütfen tekrar deneyin.')
      }

      record.lifecycleStatus = targetStatus
      record.reopenCount = reopenCount
      record.resolvedAt = resolvedAt
      record.closedAt = closedAt
      record.stageId = stageId
      record.resolutionNotes = resolutionNotes

      // Sync Case Profile BPF stage & resolution fields atomically inside the same transaction
      if (record.workItemType === 'case') {
        const profile =
          record.caseProfile ||
          (await CsmCaseProfile.firstOrCreate(
            { workItemId: record.id },
            { companyId, workItemId: record.id, caseType: 'incident', bpfStage: 'identify' },
            { client: trx }
          ))
        profile.useTransaction(trx)
        profile.bpfStage = CSM_LIFECYCLE_META[targetStatus].bpf
        if (options?.resolutionCode !== undefined) profile.resolutionCode = options.resolutionCode
        if (options?.rootCause !== undefined) profile.rootCause = options.rootCause
        await profile.save()
      }

      // Release agent capacity when resolved/closed
      if (
        (targetStatus === 'resolved' || targetStatus === 'closed') &&
        record.assignedAgentId &&
        cur !== 'resolved' &&
        cur !== 'closed'
      ) {
        await agentPresenceService.releaseCapacity(record.assignedAgentId, companyId, trx)
      }

      await csmEventService.emit(
        targetStatus === 'resolved'
          ? 'work_item.resolved'
          : (cur === 'resolved' || cur === 'closed') &&
              (targetStatus === 'open' || targetStatus === 'in_progress')
            ? 'work_item.reopened'
            : 'work_item.status_changed',
        record.id,
        {
          workItemId: record.id,
          code: record.code,
          fromStatus: cur,
          toStatus: targetStatus,
          reopenCount,
        },
        { companyId, trx }
      )

      return { item: record, current: cur }
    })

    // Sync Phase 2 Business-Time SLA Pause / Resume / Completion
    if (targetStatus === 'pending_customer' || targetStatus === 'on_hold') {
      await slaEngineService.pauseForWorkItem(item.id, companyId, `Durum: ${targetStatus}`)
    } else if (
      (current === 'pending_customer' || current === 'on_hold') &&
      (targetStatus === 'in_progress' || targetStatus === 'open')
    ) {
      await slaEngineService.resumeForWorkItem(item.id, companyId)
    } else if (targetStatus === 'resolved' || targetStatus === 'closed') {
      await slaEngineService.completeMetric(item.id, companyId, 'resolution')
    }

    await audit.log({
      module: 'helpdesk',
      action: 'Yaşam Döngüsü Geçişi',
      entityType: 'helpdesk_ticket',
      entityId: item.id,
      summary: `[${item.code}] ${CSM_LIFECYCLE_META[current].label} → ${CSM_LIFECYCLE_META[targetStatus].label}`,
    })

    return item
  }
}

export default new CaseLifecycleService()
