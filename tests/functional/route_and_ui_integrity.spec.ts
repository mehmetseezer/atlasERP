import http from 'node:http'
import { test } from '@japa/runner'
import server from '@adonisjs/core/services/server'
import User from '../../addons/base/models/user.ts'
import {
  resolveActiveModule,
  resolveQuickCreateRoute,
  resolvePageTitle,
  flattenMenusForSearch,
} from '../../app/core/navigation/navigation_helper.ts'
import type { MenuItem } from '../../app/core/addons/types.ts'

function extractCookies(res: Response, jar: Map<string, string>) {
  const rawList =
    typeof (res.headers as any).getSetCookie === 'function'
      ? ((res.headers as any).getSetCookie() as string[])
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')!]
        : []

  for (const raw of rawList) {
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

async function loginViaForm(baseUrl: string, email: string, password: string): Promise<string> {
  const jar = new Map<string, string>()
  const loginPageRes = await fetch(`${baseUrl}/login`, { redirect: 'manual' })
  extractCookies(loginPageRes, jar)
  const loginHtml = await loginPageRes.text()
  const csrfMatch =
    loginHtml.match(/name=['"]_csrf['"][^>]*value=['"]([^'"]+)['"]/) ||
    loginHtml.match(/value=['"]([^'"]+)['"][^>]*name=['"]_csrf['"]/) ||
    loginHtml.match(/name=['"]csrf-token['"][^>]*content=['"]([^'"]+)['"]/)
  const csrfToken = csrfMatch ? csrfMatch[1] : ''

  const body = new URLSearchParams({ _csrf: csrfToken, email, password })
  const postRes = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'cookie': serializeCookies(jar),
    },
    body: body.toString(),
    redirect: 'manual',
  })
  extractCookies(postRes, jar)
  return serializeCookies(jar)
}

test.group('Route Map, RBAC & Global UI/UX Integrity', (group) => {
  let httpServer: http.Server
  let baseUrl: string
  let adminCookie = ''
  let limitedCookie = ''
  const createdUserIds: number[] = []

  group.setup(async () => {
    httpServer = http.createServer(server.handle.bind(server))
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = httpServer.address()
    const port = typeof addr === 'object' && addr ? addr.port : 3333
    baseUrl = `http://127.0.0.1:${port}`

    const suffix = Date.now()
    const admin = await User.create({
      fullName: 'Route Audit Admin',
      email: `route_admin_${suffix}@atlas.test`,
      password: 'Password123!',
      isSuperuser: true,
      status: 'active',
    })
    const limited = await User.create({
      fullName: 'Route Audit Limited',
      email: `route_limited_${suffix}@atlas.test`,
      password: 'Password123!',
      isSuperuser: false,
      status: 'active',
    })
    createdUserIds.push(admin.id, limited.id)

    adminCookie = await loginViaForm(baseUrl, admin.email, 'Password123!')
    limitedCookie = await loginViaForm(baseUrl, limited.email, 'Password123!')
  })

  group.teardown(async () => {
    for (const id of createdUserIds) {
      await User.query().where('id', id).delete()
    }
    await new Promise<void>((resolve) => httpServer.close(() => resolve()))
  })

  test('R1: Centralized navigation helpers resolve active module, quick-create, page title, and search items', ({
    assert,
  }) => {
    const sampleMenus: MenuItem[] = [
      {
        id: 'hr',
        name: 'İnsan Kaynakları',
        icon: 'ti ti-users-group',
        route: '/hr',
        sequence: 60,
        children: [
          {
            id: 'hr_hub',
            name: 'İK Kokpiti',
            icon: 'ti ti-chart-bar',
            route: '/hr/analytics',
            sequence: 10,
            children: [
              {
                id: 'hr_analytics',
                name: 'İK Analitik Kokpiti',
                icon: 'ti ti-chart-pie',
                route: '/hr/analytics',
                sequence: 5,
              },
            ],
          },
        ],
      },
      {
        id: 'sales_root',
        name: 'Satış',
        icon: 'ti ti-shopping-bag',
        route: '/sales',
        sequence: 15,
      },
    ]

    const mockAddons: any[] = [
      {
        path: 'addons/hr',
        manifest: {
          slug: 'hr',
          name: 'İnsan Kaynakları',
          version: '1.0.0',
          active: true,
          installable: true,
          application: true,
          quickCreateRoute: '/hr/employees/create',
          quickCreateRoutes: [{ prefix: '/hr/leaves', route: '/hr/leaves/create' }],
        },
      },
      {
        path: 'addons/fleet',
        manifest: {
          slug: 'fleet',
          name: 'Filo Yönetimi',
          version: '1.0.0',
          active: true,
          installable: true,
          application: true,
          quickCreateRoute: '/fleet/vehicles/create',
          routeAliases: ['/vehicles'],
        },
      },
    ]

    sampleMenus.push({
      id: 'fleet',
      name: 'Filo Yönetimi',
      icon: 'ti ti-car',
      route: '/fleet',
      sequence: 70,
    })

    assert.equal(resolveActiveModule(sampleMenus, '/hr/employees/1', mockAddons)?.id, 'hr')
    assert.equal(resolveActiveModule(sampleMenus, '/vehicles/42', mockAddons)?.id, 'fleet')
    assert.equal(
      resolveQuickCreateRoute(sampleMenus, '/hr/analytics', mockAddons),
      '/hr/employees/create'
    )
    assert.equal(
      resolveQuickCreateRoute(sampleMenus, '/hr/leaves', mockAddons),
      '/hr/leaves/create'
    )
    assert.equal(
      resolveQuickCreateRoute(sampleMenus, '/fleet', mockAddons),
      '/fleet/vehicles/create'
    )
    assert.equal(
      resolvePageTitle(sampleMenus, '/hr/analytics', mockAddons),
      'İK Analitik Kokpiti · İnsan Kaynakları — Atlas ERP'
    )

    const flat = flattenMenusForSearch(sampleMenus)
    assert.isAtLeast(flat.length, 3)
    assert.isTrue(flat.some((i) => i.route === '/hr/analytics'))
  })

  test('R2: Hardened admin & accounting routes block unprivileged users with 403', async ({
    assert,
  }) => {
    const protectedUrls = [
      '/apps',
      '/settings',
      '/settings/currencies',
      '/invoicing/accounting/journals',
    ]
    for (const url of protectedUrls) {
      const res = await fetch(`${baseUrl}${url}`, {
        headers: { cookie: limitedCookie },
        redirect: 'manual',
      })
      assert.equal(res.status, 403, `Expected 403 for unprivileged user on ${url}`)
    }
  })

  test('R3: Rendered layout emits valid #atlas-menus JSON and dynamic <title>', async ({
    assert,
  }) => {
    const res = await fetch(`${baseUrl}/hr`, {
      headers: { cookie: adminCookie },
      redirect: 'manual',
    })
    assert.equal(res.status, 200)

    const html = await res.text()
    assert.include(html, '<title>Çalışanlar (360°) · İnsan Kaynakları — Atlas ERP</title>')

    const match = html.match(
      /<script id="atlas-menus" type="application\/json">([\s\S]*?)<\/script>/
    )
    assert.isNotNull(match, '#atlas-menus script tag must exist')
    const parsed = JSON.parse(match![1].trim())
    assert.isArray(parsed)
    assert.isAbove(parsed.length, 10)
  })
})
