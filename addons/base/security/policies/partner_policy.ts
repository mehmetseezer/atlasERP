import type { Policy } from '../../../../app/core/security/policy.ts'
import type { ExecutionContext } from '../../../../app/core/security/context.ts'
import type User from '../../models/user.ts'
import type Partner from '../../models/partner.ts'
import type { ModelQueryBuilderContract, LucidModel, LucidRow } from '@adonisjs/lucid/types/model'

export class PartnerPolicy implements Policy<Partner> {
  canRead(user: User, record: Partner, ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true

    if (ctx?.companyId && record.companyId && record.companyId !== ctx.companyId) {
      return false
    }

    return true
  }

  canUpdate(user: User, record: Partner, ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true

    if (ctx?.companyId && record.companyId && record.companyId !== ctx.companyId) {
      return false
    }

    return true
  }

  canDelete(user: User, record: Partner, ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true

    if (ctx?.companyId && record.companyId && record.companyId !== ctx.companyId) {
      return false
    }

    return true
  }

  /**
   * Database Query Scoping for Partner records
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

export default new PartnerPolicy()
