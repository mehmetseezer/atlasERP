import { test } from '@japa/runner'
import http from 'node:http'
import server from '@adonisjs/core/services/server'
import User from '../../addons/base/models/user.ts'

/**
 * Exhaustive list of static GET UI pages across all 16 Atlas ERP addons.
 * Any page returning >= 400 (especially 500 Edge/controller render errors) fails CI immediately.
 */
const UI_ROUTES: readonly string[] = [
  // Base & Settings
  '/',
  '/apps',
  '/settings',
  '/settings/general',
  '/settings/permissions',
  '/settings/schedules',
  '/settings/audit-logs',
  '/settings/mail',
  '/settings/currencies',

  // Contacts
  '/contacts',
  '/contacts/create',
  '/contacts/settings',

  // CRM
  '/crm',
  '/crm/list',
  '/crm/create',
  '/crm/settings',

  // Helpdesk (Enterprise CSM Phase 1)
  '/helpdesk',
  '/helpdesk/workspace',
  '/helpdesk/supervisor',
  '/helpdesk/queues',
  '/helpdesk/agents',
  '/helpdesk/routing',
  '/helpdesk/entitlements',
  '/helpdesk/create',
  '/helpdesk/sla',
  '/helpdesk/settings',

  // HR
  '/hr',
  '/hr/employees/1',
  '/hr/employees/create',
  '/hr/leaves',
  '/hr/leaves/create',
  '/hr/expenses',
  '/hr/payroll',
  '/hr/recruitment',
  '/hr/recruitment/applicants',
  '/hr/recruitment/kanban',
  '/hr/departments',
  '/hr/attendance',
  '/hr/org-chart',
  '/hr/assets',
  '/hr/appraisals',
  '/hr/analytics',
  '/hr/me',
  '/hr/shifts',
  '/hr/holidays',
  '/hr/advances',
  '/hr/benefits',
  '/hr/trainings',
  '/hr/skills',
  '/hr/goals',
  '/hr/communications',
  '/hr/discipline',
  '/hr/settings',

  // Invoicing & Accounting
  '/invoicing',
  '/invoicing/invoices',
  '/invoicing/bills',
  '/invoicing/create',
  '/invoicing/dms',
  '/invoicing/chart-of-accounts',
  '/invoicing/journals',
  '/invoicing/journals/create',
  '/invoicing/reports/trial-balance',
  '/invoicing/reports/balance-sheet',
  '/invoicing/reports/income-statement',
  '/invoicing/bank-statements',
  '/invoicing/settings',

  // MRP & Maintenance
  '/mrp',
  '/mrp/boms',
  '/mrp/boms/create',
  '/mrp/workcenters',
  '/mrp/maintenance',
  '/mrp/orders',
  '/mrp/orders/create',
  '/mrp/settings',

  // Platform Admin
  '/platform-admin',

  // Portal
  '/portal',
  '/portal/orders',
  '/portal/invoices',
  '/portal/tickets',

  // POS
  '/pos',
  '/pos/sessions',

  // Product
  '/product',
  '/product/create',
  '/product/variants',
  '/product/attributes',
  '/product/pricelists',
  '/product/categories',
  '/product/categories/create',
  '/product/settings',

  // Project (Dynamics 365 Project Operations & EPPM)
  '/project',
  '/project/projects',
  '/project/programs',
  '/project/planning',
  '/project/analytics',
  '/project/create',
  '/project/time-entries',
  '/project/expenses',
  '/project/materials',
  '/project/approvals',
  '/project/resources',
  '/project/resource-requests',
  '/project/subcontracts',
  '/project/risks',
  '/project/quotes',
  '/project/contracts',
  '/project/actuals',
  '/project/billing-backlog',
  '/project/invoices',
  '/project/settings',

  // Purchase
  '/purchase',
  '/purchase/create',
  '/purchase/settings',

  // Quality
  '/quality',
  '/quality/overview',
  '/quality/points',
  '/quality/checks',
  '/quality/alerts',
  '/quality/teams',

  // Sales
  '/sales',
  '/sales/create',
  '/sales/settings',

  // Stock
  '/stock',
  '/stock/movements',
  '/stock/movements/create',
  '/stock/transfers',
  '/stock/adjustments',
  '/stock/lots',
  '/stock/orderpoints',
  '/stock/locations',
  '/stock/locations/create',
  '/stock/settings',
]

function extractCookies(res: Response, jar: Map<string, string>) {
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0]
    const eqIdx = firstPart.indexOf('=')
    if (eqIdx > 0) {
      jar.set(firstPart.slice(0, eqIdx).trim(), firstPart.slice(eqIdx + 1).trim())
    }
  }
}

function serializeCookies(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
}

test.group('UI Routes Smoke Test (All 16 Addons)', (group) => {
  let httpServer: http.Server
  let baseUrl: string
  let authCookieHeader = ''

  group.setup(async () => {
    httpServer = http.createServer(server.handle.bind(server))
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = httpServer.address()
    const port = typeof addr === 'object' && addr ? addr.port : 3333
    baseUrl = `http://127.0.0.1:${port}`

    const email = `smoke_admin_${Date.now()}@atlas.test`
    const password = 'Password123!'
    await User.create({
      fullName: 'Smoke Test SuperAdmin',
      email,
      password,
      isSuperuser: true,
      status: 'active',
    })

    const jar = new Map<string, string>()

    // 1. Fetch /login to get CSRF token + session cookie
    const loginPageRes = await fetch(`${baseUrl}/login`, { redirect: 'manual' })
    extractCookies(loginPageRes, jar)
    const loginHtml = await loginPageRes.text()
    const csrfMatch =
      loginHtml.match(/name=['"]_csrf['"][^>]*value=['"]([^'"]+)['"]/) ||
      loginHtml.match(/value=['"]([^'"]+)['"][^>]*name=['"]_csrf['"]/) ||
      loginHtml.match(/name=['"]csrf-token['"][^>]*content=['"]([^'"]+)['"]/)
    const csrfToken = csrfMatch ? csrfMatch[1] : ''
    if (!csrfToken) {
      throw new Error('Could not extract CSRF token from /login page')
    }

    // 2. Authenticate via POST /login
    const form = new URLSearchParams({
      email,
      password,
      _csrf: csrfToken,
    })
    const postRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Cookie': serializeCookies(jar),
      },
      body: form.toString(),
      redirect: 'manual',
    })
    extractCookies(postRes, jar)
    const postLocation = postRes.headers.get('location') || ''
    if (postRes.status !== 302 || postLocation.includes('/login')) {
      throw new Error(`Smoke test login failed: status=${postRes.status}, location=${postLocation}`)
    }
    authCookieHeader = serializeCookies(jar)
  })

  group.teardown(async () => {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()))
    })
  })

  test('UI1: All static GET pages across all 16 addons render without 4xx/5xx errors', async ({
    assert,
  }) => {
    const failures: string[] = []

    for (const routePath of UI_ROUTES) {
      const res = await fetch(`${baseUrl}${routePath}`, {
        headers: {
          Cookie: authCookieHeader,
          Accept: 'text/html,application/xhtml+xml',
        },
        redirect: 'manual',
      })

      const location = res.headers.get('location') || ''
      if (res.status === 302 && location.includes('/login')) {
        failures.push(`GET ${routePath} -> redirected back to /login (auth session lost)`)
        continue
      }

      // Accept 200 OK or intentional non-login 302 redirect (e.g. /pos -> /pos/sessions)
      if (res.status >= 400) {
        const body = await res.text()
        const titleMatch = body.match(/<title>([^<]+)<\/title>/i)
        const snippet = titleMatch ? titleMatch[1].trim() : body.slice(0, 180).replace(/\s+/g, ' ')
        failures.push(`GET ${routePath} -> HTTP ${res.status} (${snippet})`)
      }
    }

    assert.deepEqual(
      failures,
      [],
      `Found ${failures.length} failing UI route(s):\n  - ${failures.join('\n  - ')}`
    )
  }).timeout(60_000)
})
