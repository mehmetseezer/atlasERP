/** Yedekleme ekranı (ADR-0055): yalnızca yetkili yönetici saati değiştirir ve yedek alır. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const LOCAL = { email: 'sirket@acme.test', password: 'Yerel-Anahtar-2026' }

describe('yedekleme ekranı', () => {
  let harness: HttpHarness
  let admin: CookieClient

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base'], env: { ATLAS_EMBEDDED_WORKER: 'false' } })
    const { companyId } = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.', taxNumber: '1234567890' },
      admin: { name: 'Yönetici', ...ADMIN },
    })
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'Ayar sorumlusu', permissions: ['base.settings.manage'] }, companyId)
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name: 'Şirket', ...LOCAL }, companyId)
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] }, companyId)
    admin = harness.client()
    await admin.login(ADMIN.email, ADMIN.password)
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('şirket ayarı yetkisi yetmez; menüde de görünmez', async () => {
    const web = harness.client()
    await web.login(LOCAL.email, LOCAL.password)
    expect((await web.get('/')).text).not.toContain('/system/backups')
    expect((await web.get('/system/backups')).status).toBe(403)
    expect((await web.post('/system/backups', { enabled: 'on', time: '03:00', keep: '1', 'days[]': '1' })).status).toBe(403)
    expect((await web.post('/system/backups/run')).status).toBe(403)
    expect((await harness.client().get('/system/backups')).status).toBe(401)
  })

  it('yönetici saati, günleri ve saklama sayısını belirler', async () => {
    expect((await admin.get('/')).text).toContain('/system/backups')
    const page = await admin.get('/system/backups')
    expect(page.status).toBe(200)
    expect(page.text).toContain('value="02:00"')
    const saved = await admin.post('/system/backups', { enabled: 'on', time: '23:30', keep: '30', 'days[]': '5' })
    expect(saved.headers.get('location')).toBe('/system/backups?done=saved')
    const after = await admin.get('/system/backups?done=saved')
    expect(after.text).toContain('value="23:30"')
    expect(after.text).toContain('value="30"')
    expect(after.text).toMatch(/Sıradaki yedek: [\d.]+ 23:30/)
    expect(after.text.match(/id="day-\d"[^>]*checked/g)).toHaveLength(1)
    const bad = await admin.post('/system/backups', { enabled: 'on', time: '23:30', keep: '' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('en az bir gün seçin')
  })

  it('elle yedek arka planda alınır ve listelenir', async () => {
    expect((await admin.post('/system/backups/run')).status).toBe(303)
    await admin.post('/system/backups/run')
    expect((await admin.get('/system/backups')).text).toContain('Bir yedek sırada')
    expect(await harness.drainJobs()).toMatchObject({ done: 1, dead: 0 })
    const page = await admin.get('/system/backups')
    expect(page.text).toContain('Elle')
    expect(page.text).toContain('Tamam')
    expect(page.text).not.toContain('Bir yedek sırada')
  })
})
