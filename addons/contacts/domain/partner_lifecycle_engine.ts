import type { PartnerLifecycleStatus } from '../constants.ts'

/**
 * PartnerLifecycleEngine — SAP BP / Dynamics 365 Account Lifecycle State Machine.
 */

const ALLOWED_TRANSITIONS: Record<PartnerLifecycleStatus, PartnerLifecycleStatus[]> = {
  draft: ['pending_approval', 'active', 'archived'],
  pending_approval: ['active', 'draft', 'blocked'],
  active: ['on_hold', 'blocked', 'archived'],
  on_hold: ['active', 'blocked', 'archived'],
  blocked: ['active', 'archived'],
  archived: ['active', 'draft'],
}

export class PartnerLifecycleEngine {
  static getAllowedNextStates(current: PartnerLifecycleStatus): PartnerLifecycleStatus[] {
    return ALLOWED_TRANSITIONS[current] || ['active']
  }

  static canTransition(from: PartnerLifecycleStatus, to: PartnerLifecycleStatus): boolean {
    if (from === to) return false
    return (ALLOWED_TRANSITIONS[from] || []).includes(to)
  }

  static requiresReason(target: PartnerLifecycleStatus): boolean {
    return target === 'on_hold' || target === 'blocked'
  }
}
