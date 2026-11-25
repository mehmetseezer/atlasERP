import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { CompanyAccessDeniedError } from '../core/security/errors.ts'
import Company from '../../addons/base/models/company.ts'
import type User from '../../addons/base/models/user.ts'
import db from '@adonisjs/lucid/services/db'

export default class CompanyContextMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const user = (ctx.auth as any)?.user as User | undefined

    if (!user) {
      return next()
    }

    const headerCompanyId = ctx.request.header('x-company-id')
    let activeCompanyId: number | null = null

    if (headerCompanyId) {
      const requestedId = Number.parseInt(headerCompanyId, 10)
      if (Number.isNaN(requestedId)) {
        throw new CompanyAccessDeniedError(0, user.id)
      }

      // Check membership if user is not superuser
      if (!user.isSuperuser) {
        const membership = await db
          .from('user_companies')
          .where('user_id', user.id)
          .where('company_id', requestedId)
          .first()

        if (!membership) {
          throw new CompanyAccessDeniedError(requestedId, user.id)
        }
      }

      // Verify company is active
      const company = await Company.find(requestedId)
      if (!company || !company.isActive) {
        throw new CompanyAccessDeniedError(requestedId, user.id)
      }

      activeCompanyId = requestedId
    } else {
      activeCompanyId = user.defaultCompanyId
    }

    // Attach active company ID to HttpContext for downstream controllers and services
    ;(ctx as any).activeCompanyId = activeCompanyId

    return next()
  }
}
