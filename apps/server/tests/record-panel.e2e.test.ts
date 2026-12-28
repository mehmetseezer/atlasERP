/**
 * Kayıt sayfalarının ortak yan paneli (Modül Kitapçığı 02, "Kurallar" 5 ve "Etkinlik akışı, yorum ve ekler"):
 * Bilgi, Etkinlik ve Ekler sekmeleri; kaydı göremeyen kullanıcı panelini de göremez.
 */
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const SELLER = { name: 'Selin Satış', email: 'selin@acme.test', password: 'Satisci-Parola-1' }

describe('kayıt paneli', () => {
  let harness: HttpHarness
  let admin: CookieClient
  let seller: CookieClient
  let companyId: string
  let sellerId: string
  let partner: { id: string }
  let own: { id: string }
  let other: { id: string }

  const lead = (over: Record<string, unknown>) =>
    harness.dispatch<{ id: string }>('crm.create-lead.v1', { title: 'Raf ihtiyacı', companyName: 'Deniz Lojistik', ...over }, companyId)
  const panel = (route: string, id: string) => `/records/${route}/${id}`

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'crm'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Satışçı', permissions: ['crm.lead.read', 'crm.lead.create', 'contacts.partner.read', 'contacts.partner.read-all'] },
      companyId
    )
    sellerId = (await harness.dispatch<{ id: string }>('base.create-user.v1', SELLER, companyId)).id
    await harness.dispatch('base.set-user-roles.v1', { userId: sellerId, roleIds: [role.id] }, companyId)
    const users = await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId)
    partner = await harness.dispatch('contacts.create-partner.v1', { kind: 'person', name: 'Ayşe Yılmaz', countryCode: 'DE', roles: ['customer'] }, companyId)
    own = await lead({ ownerId: sellerId })
    other = await lead({ ownerId: users.find((u) => u.id !== sellerId)!.id })
    admin = harness.client()
    await admin.login(ADMIN.email, ADMIN.password)
    await admin.get('/')
    seller = harness.client()
    await seller.login(SELLER.email, SELLER.password)
    await seller.get('/')
  }, 120_000)
  afterAll(async () => harness?.close())

  it('kayıt sayfasında tek bir panel üç sekmeyle gelir, yeni kayıt sayfasında gelmez', async () => {
    for (const [path, route, id] of [
      [`/crm/leads/${own.id}`, 'crm.leads.show', own.id],
      [`/contacts/partners/${partner.id}`, 'contacts.partners.show', partner.id],
      [`/base/users/${sellerId}`, 'base.users.show', sellerId],
    ] as const) {
      const { status, text } = await admin.get(path)
      expect(status).toBe(200)
      expect(text.match(/class="ax-factpane"/g)).toHaveLength(1)
      for (const tab of ['Bilgi', 'Etkinlik', 'Ekler']) expect(text).toMatch(new RegExp(`role="tab"[^>]*>${tab}<`))
      for (const tab of ['activity', 'files']) expect(text).toContain(`src="${panel(route, id)}/${tab}"`)
    }
    expect((await admin.get('/crm/leads/new')).text).not.toContain('ax-factpane')
    expect((await admin.get(`/crm/leads/${own.id}?panel=files`)).text).toContain(`x-data="{ tab: 'files'`)
  })

  it('geçmişi, ilk ve son işlemi gösterir; yorum kaydın sahibine bağlantılı bildirim üretir', async () => {
    const base = panel('crm.leads.show', own.id)
    expect((await admin.get(`${base}/activity`)).text).toContain('Kayıt açıldı')
    expect((await admin.get(`${base}/info`)).text).toContain('İlk işlem')
    const sent = await admin.post(`${base}/comments`, { body: 'Teklif hazır <b>mı</b>? @selin baksın' })
    expect([sent.status, sent.headers.get('location')]).toEqual([303, `${base}/activity`])
    const shown = (await admin.get(`${base}/activity`)).text
    expect(shown).toContain('Teklif hazır &lt;b&gt;mı&lt;/b&gt;? @selin baksın')
    expect(shown).toContain('Sistem Yöneticisi')
    expect(shown).toContain('Takibi bırak')
    expect((await seller.get('/notifications/flyout')).text).toContain('Bir yorumda sizden bahsedildi')
    const empty = await admin.post(`${base}/comments`, { body: '  ' })
    expect(empty.status).toBe(422)
    expect(empty.text).toContain('Metin boş olamaz.')
    await admin.post(`${base}/follow`, { on: '0' })
    expect((await admin.get(`${base}/activity`)).text).toContain('Takip et')
  })

  it('dosya eklenir, indirilir ve kaldırılır; uygun olmayan dosya reddedilir', async () => {
    const base = panel('contacts.partners.show', partner.id)
    const pdf = { field: 'file', name: 'sözleşme.pdf', content: '%PDF-1.4 örnek', type: 'application/pdf' }
    expect((await admin.upload(`${base}/files`, {}, pdf)).status).toBe(303)
    const listed = (await admin.get(`${base}/files`)).text
    expect(listed).toContain('sözleşme.pdf')
    const link = /href="([^"]+\/files\/[^"]+)"/.exec(listed)![1]!
    const file = await admin.get(link)
    expect([file.status, file.text]).toEqual([200, '%PDF-1.4 örnek'])
    expect(file.headers.get('content-disposition')).toContain('attachment')
    expect((await admin.get(`${base}/activity`)).text).toContain('Dosya eklendi')
    const bad = await admin.upload(`${base}/files`, {}, { ...pdf, name: 'betik.exe' })
    expect([bad.status, bad.text.includes('izin verilmiyor')]).toEqual([422, true])

    // Cariyi yalnızca okuyabilen kullanıcı eki indirir ve yorum yazar ama eke dokunamaz.
    expect((await seller.get(link)).status).toBe(200)
    expect((await seller.get(`${base}/files`)).text).not.toContain('Dosya ekle')
    expect((await seller.upload(`${base}/files`, {}, pdf)).status).toBe(403)
    expect((await seller.post(`${link}/hide`)).status).toBe(403)
    expect((await seller.post(`${base}/comments`, { body: 'Gördüm' })).status).toBe(303)
    // Başka kaydın adresinden aynı ek açılamaz.
    expect((await admin.get(link.replace(base, panel('crm.leads.show', own.id)))).status).toBe(404)

    expect((await admin.post(`${link}/hide`)).status).toBe(303)
    expect((await admin.get(`${base}/files`)).text).toContain('Ek dosya yok.')
    expect((await admin.get(link)).status).toBe(404)
  })

  it('birden çok dosya bir arada eklenir; resmin küçük hâli gösterilir, resim ve PDF tarayıcıda açılır', async () => {
    const base = panel('contacts.partners.show', partner.id)
    const png = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#2266aa' } }).png().toBuffer()
    const pdf = { field: 'file', name: 'teklif.pdf', content: '%PDF-1.4 teklif' }
    const mixed = await admin.upload(`${base}/files`, {}, { field: 'file', name: 'raf.png', content: png }, { ...pdf, name: 'betik.exe' }, pdf)
    expect(mixed.status).toBe(422)
    expect(mixed.text).toMatch(/betik\.exe: Bu dosya türüne izin verilmiyor/)
    for (const name of ['raf.png', 'teklif.pdf']) expect(mixed.text).toContain(`>${name}</a>`)
    const thumb = /src="([^"]+\/thumb)"/.exec(mixed.text)![1]!
    const small = await admin.get(thumb)
    expect([small.status, small.headers.get('content-type')]).toEqual([200, 'image/webp'])
    expect((await seller.get(thumb.replace(base, panel('crm.leads.show', other.id)))).status).toBe(404)
    const opened = await admin.get(`${thumb.replace('/thumb', '')}?view=1`)
    expect(opened.headers.get('content-disposition')).toMatch(/^inline/)

    // Tarayıcıda çalışabilecek tür açılmaz, indirilir.
    await admin.upload(`${base}/files`, {}, { field: 'file', name: 'fatura.xml', content: '<a/>' })
    const xml = /href="([^"]+)"[^>]*>fatura\.xml/.exec((await admin.get(`${base}/files`)).text)![1]!
    expect((await admin.get(`${xml}?view=1`)).headers.get('content-disposition')).toMatch(/^attachment/)
  })

  it('ek sınırı kurulum ayarıdır', async () => {
    const base = panel('contacts.partners.show', partner.id)
    const upload = (mb: number) => admin.upload(`${base}/files`, {}, { field: 'file', name: `${mb}.txt`, content: new Uint8Array(mb * 1024 * 1024).fill(65) })
    expect((await upload(12)).status).toBe(303)
    const large = await upload(21)
    expect([large.status, large.text.includes('en fazla 20 MB')]).toEqual([422, true])
  })

  it('kaydı göremeyen kullanıcı panelin hiçbir ucunu kullanamaz', async () => {
    const hidden = panel('crm.leads.show', other.id)
    for (const tab of ['info', 'activity', 'files']) expect((await seller.get(`${hidden}/${tab}`)).status).toBe(404)
    expect((await seller.post(`${hidden}/comments`, { body: 'x' })).status).toBe(404)
    expect((await seller.post(`${hidden}/follow`, { on: '1' })).status).toBe(404)
    expect((await seller.get(`${panel('base.users.show', sellerId)}/activity`)).status).toBe(403)
    expect((await seller.get(`/records/crm.leads.index/${own.id}/activity`)).status).toBe(404)
    const guest = harness.client()
    expect((await guest.get(`${hidden}/activity`)).status).not.toBe(200)
  })
})
