import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import app from '@adonisjs/core/services/app'
import { CompanyAccessDeniedError } from '../core/security/errors.ts'
import { authorization } from '../core/security/authorization_service.ts'
import { filterAddonsForUser, filterMenuTreeForUser } from '../core/security/menu_filter.ts'
import type { AddonManager } from '../core/addons/manager.ts'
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
    ctx.activeCompanyId = activeCompanyId

    // Share permission-filtered menus & addons per-request so unauthorized modules
    // are hidden from the sidebar, apps dropdown, mobile drawer, and dashboard.
    if (ctx.view) {
      try {
        const addonManager = (await app.container.make('addon.manager')) as AddonManager
        const userPermissions = user.isSuperuser
          ? new Set<string>()
          : await authorization.getUserPermissions(user, activeCompanyId)

        const activeCompanyRecord = activeCompanyId ? await Company.find(activeCompanyId) : null

        ctx.view.share({
          sidebarMenus: filterMenuTreeForUser(addonManager.menus.getTree(), user, userPermissions),
          activeAddons: filterAddonsForUser(addonManager.registry.all(), user, userPermissions),
          canManageSystem: Boolean(user.isSuperuser || userPermissions.has('base.system.manage')),
          isSuperuser: Boolean(user.isSuperuser),
          activeCompany: activeCompanyRecord
            ? { id: activeCompanyRecord.id, name: activeCompanyRecord.name }
            : null,
        })
      } catch {
        // AddonManager may not be ready in isolated unit tests
      }
    }

    return next()
  }
}
