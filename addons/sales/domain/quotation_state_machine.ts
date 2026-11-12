import { InvalidStateTransitionError } from './errors.ts'
import type { QuotationState } from '../models/quotation.ts'

export class QuotationStateMachine {
  private static readonly ALLOWED_TRANSITIONS: Record<string, string[]> = {
    draft: ['sent', 'accepted', 'cancelled'],
    sent: ['accepted', 'rejected', 'expired', 'cancelled'],
    accepted: [], // Terminal - converted to SalesOrder
    rejected: ['draft'], // Can be revised
    expired: ['draft'], // Can be revised
    cancelled: [], // Terminal
  }

  static canTransition(fromState: string, toState: string): boolean {
    const allowed = this.ALLOWED_TRANSITIONS[fromState] || []
    return allowed.includes(toState)
  }

  static validateTransition(fromState: string, toState: string): void {
    if (!this.canTransition(fromState, toState)) {
      throw new InvalidStateTransitionError(fromState, toState)
    }
  }
}
