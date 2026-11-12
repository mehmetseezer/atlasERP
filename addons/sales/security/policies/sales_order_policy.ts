import type { Policy } from '../../../../app/core/security/policy.ts'
import type { ExecutionContext } from '../../../../app/core/security/context.ts'
import type User from '../../../base/models/user.ts'
import type SalesOrder from '../../models/sales_order.ts'
import type { ModelQueryBuilderContract, LucidModel, LucidRow } from '@adonisjs/lucid/types/model'

export class SalesOrderPolicy implements Policy<SalesOrder> {
  /**
   * Record-Level Read check
   */
  canRead(user: User, record: SalesOrder, ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true

    if (ctx?.companyId && record.companyId && record.companyId !== ctx.companyId) {
      return false
    }

    return true
  }

  /**
   * Record-Level Update check (Commercial Freeze: cannot edit confirmed or locked orders)
   */
  canUpdate(user: User, record: SalesOrder, _ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true
    const st = record.state || record.status || 'draft'
    return st === 'draft' || st === 'sent'
  }

  /**
   * Record-Level Delete check
   */
  canDelete(user: User, record: SalesOrder, _ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true
    const st = record.state || record.status || 'draft'
    return st === 'draft'
  }

  /**
   * Domain Business Action check (confirm, lock, cancel)
   */
  canExecute(user: User, action: string, record: SalesOrder, _ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true
    const st = record.state || record.status || 'draft'

    if (action === 'confirm') {
      return st === 'draft' || st === 'sent'
    }

    if (action === 'lock') {
      return st === 'confirmed'
    }

    if (action === 'cancel') {
      // Locked orders can NEVER be cancelled
      if (st === 'locked' || st === 'done') return false
      return st !== 'cancelled'
    }

    return true
  }

  /**
   * Database Query Scoping (Multi-Company Isolation)
   */
  scopeReadQuery<M extends LucidModel, R extends LucidRow>(
    query: ModelQueryBuilderContract<M, R>,
    user: User,
    ctx?: ExecutionContext
  ): ModelQueryBuilderContract<M, R> {
    if (user.isSuperuser) return query

    if (ctx?.companyId) {
      query.where('company_id', ctx.companyId)
    }

    return query
  }
}

export default new SalesOrderPolicy()
