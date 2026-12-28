/** Kişisel ayarlar (ADR-0065): tercih hesapta saklanır, yalnızca sahibini etkiler ve bütün listelerde geçerlidir. */
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const OTHER = { email: 'b@acme.test', password: 'Mavi-Deniz-Kalem-41' }

describe('kişisel ayarlar', () => {
  let harness: HttpHarness
  let admin: CookieClient
  let companyId = ''
  const open = async (who: typeof ADMIN) => {
    const client = harness.client()
    await client.login(who.email, who.password)
    await client.get('/')
    return client
  }
  const format = async (client: CookieClient) =>
    /name="atlas-format" content="([^"]*)"/.exec((await client.get('/account/settings')).text)?.[1]?.replace(/&quot;/g, '"')

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts'], env: { RATE_LIMIT_PER_MINUTE: '5000' } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ltd' }, admin: { name: 'Admin User', ...ADMIN } })
    companyId = setup.companyId
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'Reader', permissions: ['base.company.read'] }, companyId)
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name: 'Second', email: OTHER.email, roleIds: [role.id] }, companyId)
    await harness.dispatch('base.set-user-password.v1', { id: user.id, password: OTHER.password }, companyId)
    admin = await open(ADMIN)
  }, 60_000)
  afterAll(() => harness?.close())

  it('oturum açmayan ziyaretçi sayfayı göremez ve tercih yazamaz', async () => {
    const guest = harness.client()
    const page = await guest.get('/account/settings')
    expect([page.status, page.headers.get('location')]).toEqual([302, '/'])
    await guest.get('/')
    expect((await guest.post('/account/preferences', { theme: 'dark' }, { accept: 'application/json' })).status).toBe(401)
  })

  it('seçim her cihazda geçerlidir, başka kullanıcıyı etkilemez, boş seçim varsayılana döner', async () => {
    expect(await format(admin)).toBe('{"number":"tr-TR","date":"dmy."}')
    const saved = await admin.post('/account/settings', { locale: 'tr', numberFormat: 'point', dateFormat: 'ymd-', theme: 'dark', motion: 'reduced', pageSize: '15' })
    expect([saved.status, saved.headers.get('location')]).toEqual([303, '/account/settings?saved=1'])
    const elsewhere = await open(ADMIN)
    expect(await format(elsewhere)).toBe('{"number":"en-GB","date":"ymd-"}')
    expect((await elsewhere.get('/')).text).toContain('var look = {"theme":"dark","motion":"reduced"}')
    expect(await format(await open(OTHER))).toBe('{"number":"tr-TR","date":"dmy."}')
    await admin.post('/account/settings', { numberFormat: '', dateFormat: '' })
    expect(await format(elsewhere)).toBe('{"number":"tr-TR","date":"dmy."}')
    expect((await elsewhere.get('/')).text).toContain('"theme":"dark"')
  })

  it('biçim seçilmediyse dile uyar', async () => {
    const other = await open(OTHER)
    await other.post('/account/settings', { locale: 'en' })
    expect(await format(other)).toBe('{"number":"en-GB","date":"dmy/"}')
  })

  it('listeler seçilen satır sayısını, tarihler seçilen biçimi kullanır', async () => {
    for (let n = 10; n < 28; n++) await harness.dispatch('contacts.create-segment.v1', { name: `Grup ${n}` }, companyId)
    const rows = async () => new Set((await admin.get('/contacts/segments')).text.match(/Grup \d\d/g)).size
    await admin.post('/account/preferences', { pageSize: '15', dateFormat: 'mdy/' })
    expect(await rows()).toBe(15)
    expect((await admin.get('/base/audit')).text).toMatch(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/)
    await admin.post('/account/preferences', { pageSize: '', dateFormat: '' })
    expect(await rows()).toBe(18)
    expect((await admin.get('/base/audit')).text).toMatch(/\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/)
  })

  it('profil resmini yalnızca kendisi değiştirir, aynı şirketin üyeleri görür', async () => {
    const other = await open(OTHER)
    const png = await sharp({ create: { width: 900, height: 300, channels: 3, background: '#aa2266' } }).png().toBuffer()
    const photo = { field: 'photo', name: 'ben.png', content: png }
    const bad = await admin.upload('/account/photo', {}, { ...photo, content: 'resim değil' })
    expect([bad.status, bad.text.includes('Resim açılamadı')]).toEqual([422, true])
    expect((await admin.upload('/account/photo', {}, photo)).status).toBe(303)
    const url = /src="(\/account\/photos\/[^"]+)"/.exec((await admin.get('/')).text)![1]!
    const shown = await other.get(url)
    expect([shown.status, shown.headers.get('content-type')]).toEqual([200, 'image/webp'])
    expect((await admin.get('/base/users')).text).toContain(url)
    expect((await other.get('/')).text).not.toContain('/account/photos/')

    const foreign = await harness.dispatch<{ id: string }>('base.create-company.v1', { code: 'DIS', legalName: 'Dış Ltd' }, companyId)
    const outsider = { email: 'c@dis.test', password: 'Mavi-Deniz-Kalem-41' }
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name: 'Third', email: outsider.email, roleIds: [] }, foreign.id)
    await harness.dispatch('base.set-user-password.v1', { id: user.id, password: outsider.password }, foreign.id)
    expect((await (await open(outsider)).get(url)).status).toBe(404)
    expect((await harness.client().get(url)).status).toBe(404)

    expect((await admin.post('/account/photo/remove')).status).toBe(303)
    expect((await admin.get('/')).text).not.toContain('/account/photos/')
    expect((await admin.get(url)).status).toBe(404)
  })

  it('listede olmayan değer kaydedilmez', async () => {
    const bad = await admin.post('/account/preferences', { theme: 'pembe' }, { accept: 'application/json' })
    expect(bad.status).toBe(422)
    expect((await admin.get('/')).text).toContain('"theme":"dark"')
    expect((await admin.post('/account/preferences', { theme: 'light' }, { accept: 'application/json' })).status).toBe(204)
    expect((await admin.get('/')).text).toContain('"theme":"light"')
  })
})
