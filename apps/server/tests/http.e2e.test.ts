/**
 * HTTP uçtan uca doğrulama (PDF 12.1 Aşama 4 ve 8.4 istek güvenlik hattı):
 * gerçek AdonisJS middleware zinciri, gerçek SQLite, gerçek Edge render.
 */
import { readFileSync } from 'node:fs'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SqliteSessionStore } from '@atlas/core-security'
import { DEV_USER_ID } from '../http/dev_login.ts'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const READ = 'example.note.read'
const CREATE = 'example.note.create'
const TURBO = { accept: 'text/vnd.turbo-stream.html, text/html' }

describe('HTTP adaptörü (Aşama 4)', () => {
  let harness: HttpHarness
  const actAs = (...permissions: string[]) => harness.setIdentity(DEV_USER_ID, permissions)

  beforeAll(async () => {
    harness = await startHttpApp({
      memberships: { [DEV_USER_ID]: ['co-A'] },
      installModules: ['example'],
      env: { RATE_LIMIT_PER_MINUTE: '120', AUTH_RATE_LIMIT_PER_MINUTE: '30', AUTH_ACCOUNT_FREE_ATTEMPTS: '3' },
    })
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('güvenlik başlıklarını ve güvenli oturum çerezini gönderir (PDF 8.5, 8.10)', async () => {
    const response = await harness.client().get('/')
    expect(response.status).toBe(200)
    const h = response.headers
    expect(h.get('content-security-policy')).toMatch(/default-src 'self'/)
    expect(h.get('content-security-policy')).toMatch(/script-src 'self' 'nonce-[^']+'/)
    expect(h.get('content-security-policy')).toMatch(/frame-ancestors 'none'/)
    expect(h.get('x-frame-options')).toBe('DENY')
    expect(h.get('x-content-type-options')).toBe('nosniff')
    expect(h.get('strict-transport-security')).toMatch(/max-age=\d+/)
    expect(h.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(h.get('x-powered-by')).toBeNull()
    const cookie = h.getSetCookie().find((c) => c.startsWith('atlas_session='))
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/SameSite=Lax/)
  })

  it('Turbo formu yönlendirmeden sayfa dönerse 422 alır; düz form 200 alır', async () => {
    const client = harness.client()
    await client.get('/password/forgot')
    expect((await client.post('/password/forgot', { email: 'yok@acme.test' })).status).toBe(200)
    expect((await client.post('/password/forgot', { email: 'yok@acme.test' }, TURBO)).status).toBe(422)
  })

  it('oturum kimliğini veritabanında yalnızca özetiyle tutar', async () => {
    const client = harness.client()
    await client.get('/')
    const signed = decodeURIComponent(client.cookies.get('atlas_session')!)
    const sessionId = JSON.parse(Buffer.from(signed.slice(2).split('.')[0]!, 'base64url').toString()).message as string
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      const rows = db.prepare('SELECT id_hash, data FROM core_sessions').all() as Array<{ id_hash: string; data: string }>
      expect(rows.map((r) => r.id_hash)).toContain(SqliteSessionStore.hashId(sessionId))
      expect(JSON.stringify(rows)).not.toContain(sessionId)
    } finally {
      db.close()
    }
  })

  it('correlation id: güvenli gelen değeri taşır, güvensizini yeniler', async () => {
    const client = harness.client()
    expect((await client.get('/', { 'x-request-id': 'trace-123' })).headers.get('x-request-id')).toBe('trace-123')
    const unsafe = (await client.get('/', { 'x-request-id': '<script>' })).headers.get('x-request-id')
    expect(unsafe).not.toBe('<script>')
    expect(unsafe).toMatch(/^[A-Za-z0-9._-]+$/)
  })

  it('CSRF token’sız formu 419 ile reddeder (PDF 8.4 adım 4)', async () => {
    const client = harness.client()
    await client.get('/')
    const response = await client.request('POST', '/_dev/login', { form: {}, headers: { accept: 'application/json' } })
    expect(response.status).toBe(419)
    expect(JSON.parse(response.text).error.code).toBe('CSRF_TOKEN_INVALID')
  })

  it('oturumsuz istek korumalı sayfada 401 alır; ayrıntı sızmaz (PDF 8.4 adım 5)', async () => {
    const client = harness.client()
    const json = await client.get('/example/notes', { accept: 'application/json' })
    expect(json.status).toBe(401)
    expect(JSON.parse(json.text)).toMatchObject({ error: { code: 'UNAUTHENTICATED' } })
    const html = await client.get('/example/notes')
    expect(html.status).toBe(401)
    expect(html.text).toContain('İzleme kimliği')
    expect(html.text).not.toMatch(/at .*\.ts:\d+/)
  })

  it('okuma izni olan kullanıcı sayfayı ve menüyü görür, not oluşturamaz (403)', async () => {
    await actAs(READ)
    const client = harness.client()
    await client.devLogin()
    const page = await client.get('/example/notes')
    expect(page.status).toBe(200)
    expect(page.text).toContain('Örnek Notlar')
    expect(page.text).toContain('href="/example/notes"')
    expect(page.text).toContain('id="notes-list"')
    const denied = await client.post('/example/notes', { title: 'Yasak' }, { ...TURBO, accept: 'application/json' })
    expect(denied.status).toBe(403)
    expect(JSON.parse(denied.text).error.code).toBe('FORBIDDEN')
  })

  it('menü yetkiye göre süzülür: izinsiz kullanıcı Example menüsünü görmez', async () => {
    await actAs()
    const client = harness.client()
    await client.devLogin()
    const home = await client.get('/')
    expect(home.status).toBe(200)
    expect(home.text).not.toContain('href="/example/notes"')
    expect((await client.get('/example/notes')).status).toBe(403)
  })

  it('Turbo Stream ile not oluşturur; komut bus + UoW + outbox aynı şirket bağlamında çalışır', async () => {
    await actAs(READ, CREATE)
    const client = harness.client()
    await client.devLogin()
    await client.get('/example/notes')
    const response = await client.post('/example/notes', { title: 'Turbo <notu>', body: 'gövde' }, TURBO)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/^text\/vnd\.turbo-stream\.html/)
    expect(response.text).toContain('<turbo-stream action="prepend" target="notes-list">')
    expect(response.text).toContain('Turbo &lt;notu&gt;')
    expect(response.text).not.toContain('Turbo <notu>')

    const db = new Database(harness.dbFile, { readonly: true })
    try {
      expect(db.prepare('SELECT company_id, title FROM example_notes').all()).toContainEqual({ company_id: 'co-A', title: 'Turbo <notu>' })
      expect(db.prepare("SELECT event_name, company_id, actor_id FROM core_outbox WHERE event_name = 'example.note-created.v1'").all()).toContainEqual({
        event_name: 'example.note-created.v1',
        company_id: 'co-A',
        actor_id: DEV_USER_ID,
      })
    } finally {
      db.close()
    }
  })

  it('Turbo olmadan form gönderimi 303 ile listeye döner', async () => {
    await actAs(READ, CREATE)
    const client = harness.client()
    await client.devLogin()
    await client.get('/example/notes')
    const response = await client.post('/example/notes', { title: 'Klasik form' })
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('/example/notes')
    expect((await client.get('/example/notes')).text).toContain('Klasik form')
  })

  it('bilinmeyen form alanını ve domain kuralı ihlalini 422 ile formda gösterir (PDF 8.10)', async () => {
    await actAs(READ, CREATE)
    const client = harness.client()
    await client.devLogin()
    await client.get('/example/notes')
    const unknown = await client.post('/example/notes', { title: 'x', is_admin: '1' }, TURBO)
    expect(unknown.status).toBe(422)
    expect(unknown.text).toContain('beklenmeyen alanlar')
    const empty = await client.post('/example/notes', { title: '   ' }, TURBO)
    expect(empty.status).toBe(422)
    expect(empty.text).toContain('Not başlığı boş olamaz.')
  })

  it('oturumdaki kullanıcı silinirse istek kimliksiz sayılır', async () => {
    await actAs(READ)
    const client = harness.client()
    await client.devLogin()
    expect((await client.get('/example/notes')).status).toBe(200)
    await harness.removeIdentity(DEV_USER_ID) // Base'de pasifleştirme karşılığı
    expect((await client.get('/example/notes')).status).toBe(401)
  })

  it('logout oturumu kapatır ve kaydı siler', async () => {
    await actAs(READ)
    const client = harness.client()
    await client.devLogin()
    expect((await client.get('/example/notes')).status).toBe(200)
    expect((await client.post('/logout')).status).toBe(303)
    expect((await client.get('/example/notes')).status).toBe(401)
  })

  it('bilinmeyen route 404, /health public ve ayrıntısız', async () => {
    const client = harness.client()
    const missing = await client.get('/yok', { accept: 'application/json' })
    expect(missing.status).toBe(404)
    const health = await client.get('/health')
    expect(health.status).toBe(200)
    expect(JSON.parse(health.text)).toEqual({ status: 'ok' })
  })

  it('modül ikonu modülün kendi klasöründen sunulur; menü ve seçici onu kullanır', async () => {
    await actAs(READ)
    const client = harness.client()
    const icon = await client.get('/addon-assets/example/icon.svg')
    expect(icon.status).toBe(200)
    expect(icon.headers.get('content-type')).toContain('image/svg+xml')
    expect(icon.text).toBe(readFileSync(new URL('../../../addons/example/icon.svg', import.meta.url), 'utf8'))
    for (const other of ['yok', 'sales', '..%2Fexample']) {
      expect((await client.get(`/addon-assets/${other}/icon.svg`)).status, other).toBe(404)
    }
    await client.devLogin()
    const page = await client.get('/example/notes')
    expect(page.text).toContain('id="ax-module-flyout"')
    expect(page.text).toContain('src="/addon-assets/example/icon.svg"')
  })

  it('tasarım önizlemesi sayfaları gerçek bileşenlerle render olur (kurumsal-v4)', async () => {
    await actAs(READ)
    const client = harness.client()
    await client.devLogin()
    const pages: Array<[string, string]> = [
      ['/example/demo', 'ax-tiles'],
      ['/example/demo/orders', 'ax-chip'],
      ['/example/demo/orders/new', 'ax-record'],
      ['/example/demo/orders/SO-2026-0148', 'ax-ctxp'],
    ]
    for (const [path, marker] of pages) {
      const page = await client.get(path)
      expect(page.status, path).toBe(200)
      expect(page.text, path).toContain('class="ax-apane"')
      expect(page.text, path).toContain(marker)
    }
  })

  it('izinsiz route yok: modül dışı her route açıkça listelenmiş public uçtur (PDF 3.7)', async () => {
    const moduleRoutes = new Set((await harness.moduleRoutes()).map((r) => r.name))
    const platformPublic = ['home', 'health', 'login', 'logout', 'company.switch', 'dev.login', 'addon.icon']
    // Unutulan parola (password.e2e.test.ts)
    platformPublic.push('password.forgot', 'password.forgot.send', 'password.reset', 'password.reset.save')
    // Oturum isteyen platform uçları (notifications.e2e.test.ts oturumsuz 401'i doğrular)
    const platformSignedIn = [
      'notifications.flyout',
      'notifications.open',
      'notifications.read-all',
      'account.settings',
      'account.settings.save', 'account.photo', 'account.photo.save', 'account.photo.remove',
      'account.preferences',
      'account.notifications',
      'account.notifications.save',
      'system.backups',
      'system.backups.save',
      'system.backups.run',
      'account.password',
      'account.password.update',
      'account.api-tokens',
      'account.api-tokens.create',
      'account.api-tokens.revoke',
    ]
    // Kaydın ve listenin kendi iznini denetler (record-panel ve list-views.e2e.test.ts)
    platformSignedIn.push('records.info', 'records.activity', 'records.comment', 'records.follow', 'records.files', 'records.attach', 'records.download', 'records.thumb', 'records.hide', 'records.messages', 'records.message-file', 'records.write', 'records.resend', 'records.message-file')
    platformSignedIn.push('views.save', 'views.delete')
    // Kullanıcının kendi tanıtım turu kaydı (tours.e2e.test.ts)
    platformSignedIn.push('tours.seen')
    // Dil seçimi ve tarayıcı metinleri (locale.e2e.test.ts)
    platformPublic.push('account.locale', 'i18n.catalog')
    // Kişisel ana sayfa (home.e2e.test.ts)
    platformSignedIn.push('home.edit', 'home.widget', 'home.save', 'home.reset')
    // Oturumsuz 404 verir (module-builder-pages.e2e.test.ts)
    platformSignedIn.push('addon.page')
    // Yalnızca Bearer token (api-tokens.e2e.test.ts tokensız 401'i doğrular)
    platformSignedIn.push('api.me', 'api.command', 'api.query')
    const transmit = ['/__transmit/events', '/__transmit/subscribe', '/__transmit/unsubscribe']
    for (const route of await harness.routerRoutes()) {
      if (moduleRoutes.has(route.name ?? '')) continue
      if (transmit.includes(route.pattern)) continue
      expect([...platformPublic, ...platformSignedIn], `listelenmemiş route: ${route.pattern}`).toContain(route.name)
    }
    expect(await harness.publicModuleRoutes()).toEqual([])
    expect((await harness.moduleRoutes()).map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /example/notes',
      'GET /example/demo',
      'GET /example/demo/orders',
      'GET /example/demo/orders/new',
      'GET /example/demo/orders/:id',
      'POST /example/notes',
    ])
  })

  it('büyük gövdeyi 413 ile reddeder (PDF 8.4 adım 3)', async () => {
    const client = harness.client()
    await client.get('/')
    const response = await client.request('POST', '/_dev/login', {
      body: `_csrf=${client.csrfToken}&x=${'a'.repeat(2 * 1024 * 1024)}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    })
    expect(response.status).toBe(413)
  })

  it('kilitli hesapla giriş denemesi handler’a ulaşmadan 429 + Retry-After alır (PDF 8.5)', async () => {
    await harness.recordLoginFailures('Kilitli@Example.com', 4)
    const client = harness.client()
    await client.get('/')
    const locked = await client.request('POST', '/_dev/login', {
      form: { _csrf: client.csrfToken, account: 'kilitli@example.com' },
      headers: { accept: 'application/json' },
    })
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(JSON.parse(locked.text).error).toMatchObject({ code: 'TOO_MANY_REQUESTS' })
    expect(locked.text).not.toMatch(/kilitli@example\.com/i)
    // Başka hesap etkilenmez
    const other = await client.request('POST', '/_dev/login', {
      form: { _csrf: client.csrfToken, account: 'baska@example.com' },
      headers: { accept: 'application/json' },
    })
    expect(other.status).toBe(303)
  })

  // Giriş uçlarının sıkı IP sınırı; sonrasında aynı IP'den giriş engellenir, bu yüzden sona yakın.
  it('giriş uçlarında genel sınırdan sıkı IP sınırı uygulanır', async () => {
    const client = harness.client()
    await client.get('/')
    let status = 0
    let sent = 0
    for (; sent < 40 && status !== 429; sent++) {
      status = (await client.request('POST', '/_dev/login', { form: { _csrf: client.csrfToken }, headers: { accept: 'application/json' } })).status
    }
    expect(status).toBe(429)
    expect(sent).toBeLessThanOrEqual(31)
  })

  // Sınır aşıldığında aynı IP'den sonraki istekler de engellenir; bu yüzden en sonda.
  it('istek sınırı aşılınca 429 döner (PDF 8.4 adım 3)', async () => {
    const client = harness.client()
    let status = 200
    for (let i = 0; i < 130 && status !== 429; i++) status = (await client.get('/health', { accept: 'application/json' })).status
    expect(status).toBe(429)
  })
})
