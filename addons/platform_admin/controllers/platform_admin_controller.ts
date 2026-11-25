import type { HttpContext } from '@adonisjs/core/http'
import Tenant from '../../base/models/tenant.ts'
import { tenantManager } from '../../../app/core/tenancy/tenant_manager.ts'
import { paginateQuery, parsePagination } from '../../../app/core/utils/pagination.ts'
import type { LicensePlan } from '../../../app/core/license/types.ts'
import audit from '../../../app/core/audit/audit_service.ts'

const VALID_PLANS: LicensePlan[] = ['community', 'starter', 'pro', 'enterprise', 'custom']

export default class PlatformAdminController {
  /**
   * SuperAdmin Tenant Dashboard (uses core pagination engine).
   */
  async index({ request, view, response }: HttpContext) {
    const pagination = parsePagination(request, 20)
    const search = String(request.input('q', '')).trim()

    const query = Tenant.query().orderBy('id', 'desc')
    if (search) {
      query.where((builder) => {
        builder.whereILike('name', `%${search}%`).orWhereILike('slug', `%${search}%`)
      })
    }

    const result = await paginateQuery(query, pagination)

    if (request.header('accept')?.includes('application/json')) {
      return response.json(result)
    }

    return view.render('platform_admin::index', {
      tenants: result.data,
      meta: result.meta,
      search,
      plans: VALID_PLANS,
    })
  }

  /**
   * Provision a new tenant with its initial company.
   */
  async store({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    const slug = String(request.input('slug', '')).trim().toLowerCase()
    const rawPlan = String(request.input('plan', 'starter')).trim() as LicensePlan
    const plan: LicensePlan = VALID_PLANS.includes(rawPlan) ? rawPlan : 'starter'

    if (!name || !slug) {
      if (request.header('accept')?.includes('application/json')) {
        return response.status(422).json({ error: 'name ve slug zorunludur.' })
      }
      session.flash('error', 'Kiracı adı ve slug zorunludur.')
      return response.redirect().back()
    }

    const tenant = await tenantManager.createTenant({ name, slug, plan })

    await audit.log({
      module: 'platform_admin',
      action: 'Kiracı Oluşturuldu',
      summary: `"${tenant.name}" (${tenant.slug}) [${tenant.plan}] planı ile oluşturuldu.`,
      entityType: 'tenant',
      entityId: tenant.id,
    })

    if (request.header('accept')?.includes('application/json')) {
      return response.status(201).json({ tenant })
    }

    session.flash('success', `"${tenant.name}" kiracısı başarıyla oluşturuldu.`)
    return response.redirect('/platform-admin')
  }

  /**
   * Upgrade or downgrade a tenant's commercial plan.
   */
  async updatePlan({ params, request, response, session }: HttpContext) {
    const tenantId = Number(params.id)
    const rawPlan = String(request.input('plan', '')).trim() as LicensePlan
    if (!VALID_PLANS.includes(rawPlan)) {
      return response.status(422).json({ error: 'Geçersiz lisans planı.' })
    }

    const tenant = await tenantManager.updatePlan(tenantId, rawPlan)

    await audit.log({
      module: 'platform_admin',
      action: 'Abonelik Planı Güncellendi',
      summary: `"${tenant.name}" planı '${rawPlan}' olarak güncellendi.`,
      entityType: 'tenant',
      entityId: tenant.id,
    })

    if (request.header('accept')?.includes('application/json')) {
      return response.json({ tenant })
    }

    session.flash('success', `"${tenant.name}" planı '${rawPlan}' olarak güncellendi.`)
    return response.redirect('/platform-admin')
  }

  /**
   * Suspend a tenant account.
   */
  async suspend({ params, request, response, session }: HttpContext) {
    const tenant = await tenantManager.suspendTenant(Number(params.id))

    if (request.header('accept')?.includes('application/json')) {
      return response.json({ tenant })
    }

    session.flash('warning', `"${tenant.name}" kiracısı askıya alındı.`)
    return response.redirect('/platform-admin')
  }

  /**
   * Reactivate a suspended tenant account.
   */
  async activate({ params, request, response, session }: HttpContext) {
    const tenant = await tenantManager.activateTenant(Number(params.id))

    if (request.header('accept')?.includes('application/json')) {
      return response.json({ tenant })
    }

    session.flash('success', `"${tenant.name}" kiracısı tekrar aktifleştirildi.`)
    return response.redirect('/platform-admin')
  }
}
