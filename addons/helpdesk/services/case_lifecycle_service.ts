import { DateTime } from 'luxon'
import HelpdeskTicket, { type CsmLifecycleStatus } from '../models/helpdesk_ticket.ts'
import HelpdeskStage from '../models/helpdesk_stage.ts'
import CsmCaseProfile, { type CsmBpfStage } from '../models/csm_case_profile.ts'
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
    const item = await HelpdeskTicket.query()
      .where('id', workItemId)
      .where('company_id', companyId)
      .preload('caseProfile')
      .firstOrFail()

    const current = (item.lifecycleStatus || 'new') as CsmLifecycleStatus
    if (current === 'merged') {
      throw new Error('Birleştirilmiş bir kayıt üzerinde durum değişikliği yapılamaz.')
    }
    if (!CaseLifecycleService.canTransition(current, targetStatus)) {
      const fromLbl = CSM_LIFECYCLE_META[current]?.label || current
      const toLbl = CSM_LIFECYCLE_META[targetStatus]?.label || targetStatus
      throw new Error(`"${fromLbl}" durumundan doğrudan "${toLbl}" durumuna geçilemez.`)
    }

    // Reopening from resolved/closed increments reopenCount
    if (
      (current === 'resolved' || current === 'closed') &&
      (targetStatus === 'open' || targetStatus === 'in_progress')
    ) {
      item.reopenCount = Number(item.reopenCount || 0) + 1
      item.resolvedAt = null
      item.closedAt = null
    }

    item.lifecycleStatus = targetStatus
    if (targetStatus === 'resolved') {
      item.resolvedAt = DateTime.now()
      if (options?.resolutionNotes !== undefined) {
        item.resolutionNotes = options.resolutionNotes
      }
      const closeStage = await HelpdeskStage.query()
        .where('is_close_stage', true)
        .orderBy('sequence', 'asc')
        .first()
      if (closeStage) item.stageId = closeStage.id
    } else if (targetStatus === 'closed') {
      item.closedAt = DateTime.now()
      if (!item.resolvedAt) item.resolvedAt = DateTime.now()
    }

    await item.save()

    // Sync Case Profile BPF stage & resolution fields if this is a Case
    if (item.workItemType === 'case') {
      const profile =
        item.caseProfile ||
        (await CsmCaseProfile.firstOrCreate(
          { workItemId: item.id },
          { companyId, workItemId: item.id, caseType: 'incident', bpfStage: 'identify' }
        ))
      profile.bpfStage = CSM_LIFECYCLE_META[targetStatus].bpf
      if (options?.resolutionCode !== undefined) profile.resolutionCode = options.resolutionCode
      if (options?.rootCause !== undefined) profile.rootCause = options.rootCause
      await profile.save()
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
