import type { Policy } from '../../../../app/core/security/policy.ts'
import type { ExecutionContext } from '../../../../app/core/security/context.ts'
import type User from '../../../base/models/user.ts'
import type { ModelQueryBuilderContract, LucidModel, LucidRow } from '@adonisjs/lucid/types/model'

export interface SalesOrderRecord {
  id: number
  userId?: number | null
  salespersonId?: number | null
  companyId?: number | null
  status: string
}

export class SalesOrderPolicy implements Policy<SalesOrderRecord> {
  /**
   * Record-Level Read check
   */
  canRead(user: User, record: SalesOrderRecord, ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true

    // If company context is specified and order has company, must match
    if (ctx?.companyId && record.companyId && record.companyId !== ctx.companyId) {
      return false
    }

    // Sales representative ownership rule: if salespersonId is set and differs from user, restricted
    if (record.salespersonId && record.salespersonId !== user.id) {
      // Check if user has global/manager override
      return false
    }

    return true
  }

  /**
   * Record-Level Update check (e.g. cannot edit confirmed orders)
   */
  canUpdate(user: User, record: SalesOrderRecord, _ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true
    return record.status === 'draft' || record.status === 'sent'
  }

  /**
   * Record-Level Delete check (e.g. cannot delete confirmed orders)
   */
  canDelete(user: User, record: SalesOrderRecord, _ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true
    return record.status === 'draft'
  }

  /**
   * Domain Business Action check (e.g. confirm, cancel)
   */
  canExecute(user: User, action: string, record: SalesOrderRecord, _ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true

    if (action === 'confirm') {
      return record.status === 'draft' || record.status === 'sent'
    }

    if (action === 'cancel') {
      return record.status !== 'cancelled'
    }

    return true
  }

  /**
   * Database Query Scoping (Odoo Record Rule equivalent)
   */
  scopeReadQuery<M extends LucidModel, R extends LucidRow>(
    query: ModelQueryBuilderContract<M, R>,
    user: User,
    ctx?: ExecutionContext
  ): ModelQueryBuilderContract<M, R> {
    if (user.isSuperuser) return query

    if (ctx?.companyId) {
      query.where((q) => {
        q.where('company_id', ctx.companyId!).orWhereNull('company_id')
      })
    }

    return query
  }
}

export default new SalesOrderPolicy()
