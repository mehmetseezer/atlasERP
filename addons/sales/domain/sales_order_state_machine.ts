import { InvalidStateTransitionError } from './errors.ts'
import type { OrderState } from '../models/sales_order.ts'

export class SalesOrderStateMachine {
  private static readonly ALLOWED_TRANSITIONS: Record<string, string[]> = {
    draft: ['sent', 'confirmed', 'cancelled'],
    sent: ['confirmed', 'cancelled'],
    confirmed: ['locked', 'cancelled'],
    locked: [], // Final operational freeze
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
