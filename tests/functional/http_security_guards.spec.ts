import { test } from '@japa/runner'
import http from 'node:http'
import server from '@adonisjs/core/services/server'
import { DateTime } from 'luxon'
import { tenantManager } from '../../app/core/tenancy/tenant_manager.ts'
import PortalController from '../../addons/portal/controllers/portal_controller.ts'
import {
  AuthorizationDeniedError,
  CompanyAccessDeniedError,
  PermissionDeniedError,
} from '../../app/core/security/errors.ts'
import HttpExceptionHandler from '../../app/exceptions/handler.ts'
import User from '../../addons/base/models/user.ts'
import Company from '../../addons/base/models/company.ts'

test.group('HTTP Security Guards & Middleware Pipeline', (group) => {
  let httpServer: http.Server
  let baseUrl: string

  group.setup(async () => {
    httpServer = http.createServer(server.handle.bind(server))
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = httpServer.address()
    const port = typeof addr === 'object' && addr ? addr.port : 3333
    baseUrl = `http://127.0.0.1:${port}`
  })

  group.teardown(async () => {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()))
    })
  })

  test('S1: Unauthenticated requests to protected ERP addon routes are blocked', async ({
    assert,
  }) => {
    const protectedPaths = [
      '/',
      '/sales',
      '/invoicing',
      '/stock',
      '/hr',
      '/apps',
      '/settings',
      '/portal',
    ]

    for (const urlPath of protectedPaths) {
      // Browser request -> redirect to /login
      const browserRes = await fetch(`${baseUrl}${urlPath}`, { redirect: 'manual' })
      assert.equal(
        browserRes.status,
        302,
        `Expected 302 redirect to /login for browser GET ${urlPath}, got ${browserRes.status}`
      )
      assert.include(browserRes.headers.get('location') || '', '/login')

      // JSON API request -> 401 Unauthorized
      const apiRes = await fetch(`${baseUrl}${urlPath}`, {
        headers: { Accept: 'application/json' },
        redirect: 'manual',
      })
      assert.equal(
        apiRes.status,
        401,
        `Expected 401 Unauthorized for JSON GET ${urlPath}, got ${apiRes.status}`
      )
    }
  })

  test('S2: Public routes (/health, /login, /signup) remain accessible without auth', async ({
    assert,
  }) => {
    const healthRes = await fetch(`${baseUrl}/health`)
    assert.equal(healthRes.status, 200)
    const healthJson = (await healthRes.json()) as { status: string }
    assert.equal(healthJson.status, 'healthy')

    const loginRes = await fetch(`${baseUrl}/login`, { redirect: 'manual' })
    assert.equal(loginRes.status, 200)
  })

  test('S3: TenantContextMiddleware blocks suspended tenant with 403 TENANT_SUSPENDED', async ({
    assert,
  }) => {
    const slug = `susp-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const tenant = await tenantManager.createTenant({
      name: 'Suspended Corp',
      slug,
      plan: 'pro',
    })
    await tenantManager.suspendTenant(tenant.id)

    const res = await fetch(`${baseUrl}/sales`, {
      headers: {
        'Accept': 'application/json',
        'x-tenant-slug': slug,
      },
      redirect: 'manual',
    })

    assert.equal(res.status, 403)
    const body = (await res.json()) as { error: string; tenant: string }
    assert.equal(body.error, 'TENANT_SUSPENDED')
    assert.equal(body.tenant, slug)
  })

  test('S4: TenantContextMiddleware blocks expired trial tenant with 402 TRIAL_EXPIRED', async ({
    assert,
  }) => {
    const slug = `trial-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const tenant = await tenantManager.createTenant({
      name: 'Expired Trial Corp',
      slug,
      plan: 'starter',
      status: 'trial',
      trialDays: 14,
    })

    tenant.trialEndsAt = DateTime.now().minus({ days: 2 })
    await tenant.save()

    const res = await fetch(`${baseUrl}/sales`, {
      headers: {
        'Accept': 'application/json',
        'x-tenant-slug': slug,
      },
      redirect: 'manual',
    })

    assert.equal(res.status, 402)
    const body = (await res.json()) as { error: string; tenant: string }
    assert.equal(body.error, 'TRIAL_EXPIRED')
    assert.equal(body.tenant, slug)
  })

  test('S5: Portal switchContact denies non-superuser accounts (IDOR protection)', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const company = await Company.create({
      name: `Portal Sec Co ${suffix}`,
      code: `PSC_${suffix}`,
      isActive: true,
    })
    const regularUser = await User.create({
      fullName: 'Regular Customer',
      email: `customer_${suffix}@example.com`,
      password: 'Password123!',
      isSuperuser: false,
      status: 'active',
      defaultCompanyId: company.id,
    })

    const controller = new PortalController()
    const mockCtx = {
      auth: { user: regularUser },
      request: { input: () => 999 },
      response: { redirect: () => null },
      session: { put: () => null, flash: () => null },
    } as any

    await assert.rejects(() => controller.switchContact(mockCtx), AuthorizationDeniedError)
  })

  test('S6: HttpExceptionHandler maps SecurityError subclasses to 403 JSON responses', async ({
    assert,
  }) => {
    const handler = new HttpExceptionHandler()
    let capturedStatus = 0
    let capturedBody: any = null

    const mockCtx = {
      request: {
        accepts: () => 'json',
        header: () => 'application/json',
      },
      response: {
        status(code: number) {
          capturedStatus = code
          return {
            json(payload: any) {
              capturedBody = payload
              return payload
            },
          }
        },
      },
    } as any

    await handler.handle(new PermissionDeniedError('sales.order.confirm', 1, 1), mockCtx)
    assert.equal(capturedStatus, 403)
    assert.equal(capturedBody.error, 'PermissionDeniedError')

    await handler.handle(new CompanyAccessDeniedError(2, 1), mockCtx)
    assert.equal(capturedStatus, 403)
    assert.equal(capturedBody.error, 'CompanyAccessDeniedError')
  })
})
