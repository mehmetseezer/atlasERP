import type { Policy } from '../../../../app/core/security/policy.ts'
import type { ExecutionContext } from '../../../../app/core/security/context.ts'
import type User from '../../../base/models/user.ts'
import type Quotation from '../../models/quotation.ts'
import type { ModelQueryBuilderContract, LucidModel, LucidRow } from '@adonisjs/lucid/types/model'

export class QuotationPolicy implements Policy<Quotation> {
  canRead(user: User, record: Quotation, ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true

    if (ctx?.companyId && record.companyId && record.companyId !== ctx.companyId) {
      return false
    }

    return true
  }

  canUpdate(user: User, record: Quotation, _ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true
    return record.state === 'draft' || record.state === 'sent'
  }

  canDelete(user: User, record: Quotation, _ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true
    return record.state === 'draft' || record.state === 'cancelled'
  }

  canExecute(user: User, action: string, record: Quotation, _ctx?: ExecutionContext): boolean {
    if (user.isSuperuser) return true

    if (action === 'send') {
      return record.state === 'draft'
    }

    if (action === 'accept') {
      return record.state === 'draft' || record.state === 'sent'
    }

    if (action === 'cancel') {
      return record.state !== 'accepted' && record.state !== 'cancelled'
    }

    return true
  }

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

export default new QuotationPolicy()
