/** Parola değiştirme, zorunlu değişim ve sıfırlama ekranları (ADR-0057); güvenilen proxy adresi. */
import { createHash } from 'node:crypto'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const AYSE = { email: 'ayse@acme.test', password: 'Gecici-Anahtar-2026' }
const NEXT = 'Kendi-Anahtarim-2026'
const LAST = 'Sifirlanan-Anahtar-26'

describe('parola ekranları (HTTP)', () => {
  let harness: HttpHarness
  let ayseId: string
  let companyId: string

  beforeAll(async () => {
    harness = await startHttpApp({
      installModules: ['base'],
      env: {
        AUTH_RATE_LIMIT_PER_MINUTE: '20',
        AUTH_ACCOUNT_FREE_ATTEMPTS: '3',
        TRUST_PROXY: 'loopback',
        ATLAS_MAIL_TRANSPORT: 'smtp',
        ATLAS_MAIL_FROM: 'erp@acme.test',
        SMTP_HOST: '127.0.0.1',
        ATLAS_EMBEDDED_WORKER: 'false',
      },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.', taxNumber: '1234567890' },
      admin: { name: 'Yönetici', ...ADMIN },
    })
    companyId = setup.companyId
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name: 'Ayşe', ...AYSE }, companyId)
    ayseId = user.id
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const from = (ip: string) => ({ 'x-forwarded-for': ip })
  const read = <T>(sql: string, ...args: unknown[]) => {
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      return db.prepare(sql).all(...args) as T[]
    } finally {
      db.close()
    }
  }

  it('yönetici zorunlu kıldıysa kullanıcı parolasını değiştirmeden ilerleyemez', async () => {
    const admin = harness.client()
    await admin.login(ADMIN.email, ADMIN.password)
    const form = await admin.get(`/base/users/${ayseId}`)
    expect(form.text).toContain('name="mustChange"')
    await harness.dispatch('base.set-user-password.v1', { id: ayseId, password: AYSE.password, mustChange: true }, companyId)

    const web = harness.client()
    expect((await web.login(AYSE.email, AYSE.password)).status).toBe(303)
    for (const path of ['/', '/base/users', '/account/api-tokens']) {
      const blocked = await web.get(path)
      expect([blocked.status, blocked.headers.get('location')]).toEqual([303, '/account/password'])
    }
    const page = await web.get('/account/password')
    expect(page.text).toContain('Parolanızı yöneticiniz belirledi')

    const wrong = await web.post('/account/password', { current: 'yanlis-parola', password: NEXT, confirmation: NEXT })
    expect(wrong.status).toBe(422)
    expect(wrong.text).toContain('mevcut parola hatalı')
    const differs = await web.post('/account/password', { current: AYSE.password, password: NEXT, confirmation: 'baska' })
    expect(differs.text).toContain('iki parola aynı değil')
    expect((await web.get('/')).status).toBe(303)

    const other = harness.client()
    await other.login(AYSE.email, AYSE.password)
    await web.get('/account/password')
    const before = web.cookies.get('adonis-session') ?? [...web.cookies.values()].join()
    const saved = await web.post('/account/password', { current: AYSE.password, password: NEXT, confirmation: NEXT })
    expect([saved.status, saved.headers.get('location')]).toEqual([303, '/account/password?saved=1'])
    expect(web.cookies.get('adonis-session') ?? [...web.cookies.values()].join()).not.toBe(before)
    expect((await web.get('/account/password?saved=1')).text).toContain('Parolanız değişti')
    expect((await web.get('/')).text).toContain('Ayşe')
    // Diğer oturum kapandı
    expect((await other.get('/')).text).toContain('data-testid="login-form"')
  })

  it('unutma isteği hesabın varlığını belli etmez', async () => {
    const web = harness.client()
    await web.get('/password/forgot')
    const known = await web.post('/password/forgot', { address: AYSE.email })
    const unknown = await web.post('/password/forgot', { address: 'yok@acme.test' })
    expect(known.status).toBe(200)
    const strip = (html: string) => html.replace(/(content|value|nonce)="[^"]*"/g, '')
    expect(strip(unknown.text)).toBe(strip(known.text))
    const jobs = read<{ payload: string }>("SELECT payload FROM core_jobs WHERE name = 'core.password-reset-mail' ORDER BY id")
    expect(jobs.map((j) => JSON.parse(j.payload))).toEqual([{ userId: ayseId }, { userId: null }])
  })

  it('unutma isteği hesabın başarısız giriş sayacını sıfırlamaz', async () => {
    const web = harness.client()
    await web.get('/')
    const attempt = () => web.post('/login', { email: ADMIN.email, password: 'yanlis' }, from('203.0.113.50'))
    for (let i = 0; i < 3; i++) await attempt()
    await web.post('/password/forgot', { address: ADMIN.email }, from('203.0.113.50'))
    await attempt()
    expect((await attempt()).status).toBe(429)
  })

  it('bağlantıyla yeni parola belirlenir; ikinci kullanım reddedilir', async () => {
    const token = 'A'.repeat(43)
    const db = new Database(harness.dbFile)
    db.prepare('INSERT OR REPLACE INTO core_password_resets VALUES (?, ?, ?, ?)').run(
      ayseId,
      createHash('sha256').update(token).digest('hex'),
      new Date().toISOString(),
      new Date(Date.now() + 60_000).toISOString()
    )
    db.close()
    const web = harness.client()
    const page = await web.get(`/password/reset/${token}`)
    expect(page.status).toBe(200)
    expect(page.headers.get('referrer-policy')).toBe('no-referrer')
    expect(page.headers.get('cache-control')).toContain('no-store')
    expect((await web.post(`/password/reset/${token}`, { password: 'kısa', confirmation: 'kısa' })).status).toBe(422)
    const saved = await web.post(`/password/reset/${token}`, { password: LAST, confirmation: LAST })
    expect(saved.headers.get('location')).toBe('/?password=reset')
    expect((await web.get('/?password=reset')).text).toContain('Yeni parolanızla oturum açın')
    expect((await web.get(`/password/reset/${token}`)).status).toBe(410)
    expect((await harness.client().login(AYSE.email, LAST)).status).toBe(303)
    expect((await harness.client().login(AYSE.email, NEXT)).status).toBe(401)
  })

  it('güvenilen proxy arkasında sınırlar ve denetim kaydı kullanıcının adresine göredir', async () => {
    const web = harness.client()
    await web.get('/')
    const attempt = (ip: string) => web.post('/login', { email: `${ip}@acme.test`, password: 'yanlis' }, from(ip))
    let last = 0
    for (let i = 0; i < 21; i++) last = (await attempt('203.0.113.7')).status
    expect(last).toBe(429)
    expect((await attempt('203.0.113.8')).status).toBe(401)
    const ips = read<{ ip: string }>("SELECT DISTINCT ip FROM core_audit_log WHERE action = 'auth.login' AND ip LIKE '203.%' ORDER BY ip")
    expect(ips.map((r) => r.ip)).toEqual(expect.arrayContaining(['203.0.113.7', '203.0.113.8']))
  })
})

describe('güvenilmeyen proxy (HTTP)', () => {
  it('TRUST_PROXY yoksa X-Forwarded-For sınırı aşmaya yaramaz', async () => {
    const harness = await startHttpApp({ installModules: ['base'], env: { AUTH_RATE_LIMIT_PER_MINUTE: '3' } })
    try {
      const web = harness.client()
      await web.get('/')
      const statuses: number[] = []
      for (let i = 0; i < 4; i++) statuses.push((await web.post('/login', { email: `u${i}@x.test`, password: 'x' }, { 'x-forwarded-for': `203.0.113.${i}` })).status)
      expect(statuses).toEqual([401, 401, 401, 429])
    } finally {
      await harness.close()
    }
  }, 60_000)
})
