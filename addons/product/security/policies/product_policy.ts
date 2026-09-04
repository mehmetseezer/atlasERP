import type { Policy } from '../../../../app/core/security/policy.ts'
import type { ExecutionContext } from '../../../../app/core/security/context.ts'
import type User from '../../../base/models/user.ts'
import type ProductTemplate from '../../models/product_template.ts'
import type { ModelQueryBuilderContract, LucidModel, LucidRow } from '@adonisjs/lucid/types/model'

export class ProductPolicy implements Policy<ProductTemplate> {
  canRead(_user: User, _record: ProductTemplate, _ctx?: ExecutionContext): boolean {
    // Products are global master data; any authenticated user with product read permission can read
    return true
  }

  canCreate(user: User, _input: unknown, _ctx?: ExecutionContext): boolean {
    return user.isSuperuser || user.status === 'active'
  }

  canUpdate(user: User, _record: ProductTemplate, _ctx?: ExecutionContext): boolean {
    return user.isSuperuser || user.status === 'active'
  }

  canDelete(user: User, _record: ProductTemplate, _ctx?: ExecutionContext): boolean {
    return user.isSuperuser || user.status === 'active'
  }

  scopeReadQuery<M extends LucidModel, R extends LucidRow>(
    query: ModelQueryBuilderContract<M, R>,
    _user: User,
    _ctx?: ExecutionContext
  ): ModelQueryBuilderContract<M, R> {
    // Active products query scope
    return query
  }
}

export default new ProductPolicy()
