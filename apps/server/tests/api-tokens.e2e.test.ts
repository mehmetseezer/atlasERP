/**
 * API token ve JSON API (Mimari Kitapçık 8.5): üretme (bir kez gösterilir), Bearer ile kimlik,
 * etkin yetki = rol izinleri ∩ token kapsamı, oturum çerezinin API'de geçmemesi, iptal ve
 * tekrar koruması.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEV_USER_ID } from '../http/dev_login.ts'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const CO = 'co-A'

interface ApiBody {
  data: Record<string, unknown> & { id?: string; title?: string }
  error: { code: string; message: string }
}

describe('API token ve JSON API', () => {
  let harness: HttpHarness
  let web: CookieClient

  beforeAll(async () => {
    harness = await startHttpApp({ memberships: { [DEV_USER_ID]: [CO] }, installModules: ['example'] })
    await harness.setIdentity(DEV_USER_ID, ['example.note.read', 'example.note.create'])
    web = harness.client()
    await web.devLogin()
    await web.get('/account/api-tokens')
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const issue = async (abilities: string[], name = 'Entegrasyon') => {
    const body = new URLSearchParams([
      ['_csrf', web.csrfToken],
      ['name', name],
      ['days', '30'],
      ...abilities.map((a) => ['abilities[]', a] as [string, string]),
    ])
    const response = await web.request('POST', '/account/api-tokens', {
      body: body.toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
    return { response, token: /(atl_[A-Za-z0-9_-]{43})/.exec(response.text)?.[1] }
  }

  const api = (method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(`${harness.baseUrl}${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({
      status: r.status,
      json: (await r.json().catch(() => null)) as ApiBody | null,
      headers: r.headers,
    }))

  it('sayfa kullanıcının izinlerini kapsam olarak sunar; token bir kez gösterilir', async () => {
    const page = await web.get('/account/api-tokens')
    expect(page.status).toBe(200)
    expect(page.text).toContain('example.note.read')
    const { response, token } = await issue(['example.note.read'])
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(token).toBeDefined()
    const again = await web.get('/account/api-tokens')
    expect(again.text).not.toContain(token!)
    expect(again.text).toContain(token!.slice(0, 12))
  })

  it('sahip olunmayan izin kapsama eklenemez', async () => {
    const { response, token } = await issue(['base.user.manage'])
    expect(response.status).toBe(422)
    expect(token).toBeUndefined()
  })

  it('Bearer token kimlik verir; tokensız ve yalnızca oturum çereziyle API 401 döner', async () => {
    const { token } = await issue(['example.note.read'])
    const me = await api('GET', '/api/v1/me', token)
    expect(me.status).toBe(200)
    expect(me.json!.data).toEqual({ userId: DEV_USER_ID, companyId: CO, abilities: ['example.note.read'] })

    expect((await api('GET', '/api/v1/me')).status).toBe(401)
    expect((await api('GET', '/api/v1/me', `atl_${'x'.repeat(43)}`)).status).toBe(401)
    const cookieOnly = await fetch(`${harness.baseUrl}/api/v1/me`, {
      headers: { cookie: [...web.cookies].map(([k, v]) => `${k}=${v}`).join('; ') },
    })
    expect(cookieOnly.status).toBe(401)
    expect(cookieOnly.headers.get('www-authenticate')).toContain('Bearer')
  })

  it('yetki = rol izinleri ∩ token kapsamı; çağrı bus hattından geçer', async () => {
    const { token } = await issue(['example.note.read'])
    const list = await api('POST', '/api/v1/queries/example.list-notes.v1', token, {})
    expect(list.status).toBe(200)
    expect(Array.isArray(list.json!.data)).toBe(true)

    // kapsamda olmayan komut: rol izni olsa da 403
    const denied = await api('POST', '/api/v1/commands/example.create-note.v1', token, { title: 'API notu' })
    expect(denied.status).toBe(403)
    expect(denied.json!.error.code).toBe('FORBIDDEN')

    // kapsamlı token ile komut çalışır; doğrulama hatası 422 ve alan listesi döner
    const { token: writer } = await issue(['example.note.read', 'example.note.create'], 'Yazıcı')
    const created = await api('POST', '/api/v1/commands/example.create-note.v1', writer, { title: 'API notu' })
    expect(created.status).toBe(200)
    expect(created.json!.data).toMatchObject({ title: 'API notu' })
    const invalid = await api('POST', '/api/v1/commands/example.create-note.v1', writer, { title: '' })
    expect(invalid.status).toBe(422)

    // rolden izin kalkarsa token da kaybeder
    await harness.setIdentity(DEV_USER_ID, ['example.note.create'])
    expect((await api('POST', '/api/v1/queries/example.list-notes.v1', writer, {})).status).toBe(403)
    await harness.setIdentity(DEV_USER_ID, ['example.note.read', 'example.note.create'])
  })

  it('bilinmeyen ve tür uyuşmayan handler 404; JSON olmayan gövde 415', async () => {
    const { token } = await issue(['example.note.read'])
    expect((await api('POST', '/api/v1/queries/example.yok.v1', token, {})).status).toBe(404)
    expect((await api('POST', '/api/v1/commands/example.list-notes.v1', token, {})).status).toBe(404)
    expect((await api('POST', '/api/v1/queries/../../x', token, {})).status).toBe(404)
    const form = await fetch(`${harness.baseUrl}/api/v1/queries/example.list-notes.v1`, {
      method: 'POST',
      headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'limit=1',
    })
    expect(form.status).toBe(415)
  })

  it('Idempotency-Key ile tekrar eden komut ikinci kez çalışmaz', async () => {
    const { token } = await issue(['example.note.read', 'example.note.create'])
    const key = { 'idempotency-key': 'order-import-0001' }
    const a = await api('POST', '/api/v1/commands/example.create-note.v1', token, { title: 'Tekil' }, key)
    const b = await api('POST', '/api/v1/commands/example.create-note.v1', token, { title: 'Tekil' }, key)
    expect(a.status).toBe(200)
    expect(b.json!.data.id).toBe(a.json!.data.id)
  })

  it('iptal edilen token hemen geçersiz olur', async () => {
    const { token } = await issue(['example.note.read'], 'İptal')
    const page = await web.get('/account/api-tokens')
    const row = page.text.split('<tr>').find((r) => r.includes(token!.slice(0, 12)))!
    const id = /\/account\/api-tokens\/([A-Z0-9]+)\/revoke/.exec(row)![1]
    expect((await web.post(`/account/api-tokens/${id}/revoke`)).status).toBe(303)
    expect((await api('GET', '/api/v1/me', token)).status).toBe(401)
    expect((await web.post(`/account/api-tokens/${id}/revoke`)).status).toBe(404)
  })
})
