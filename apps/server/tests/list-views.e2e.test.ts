/** Listelerin görünüm seçicisi (Modül Kitapçığı 02, "Kurallar" 4): hazır görünümler ve kullanıcının kaydettikleri. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const SELLER = { name: 'Selin Satış', email: 'selin@acme.test', password: 'Satisci-Parola-1' }

describe('liste görünümleri', () => {
  let harness: HttpHarness
  let admin: CookieClient
  let seller: CookieClient
  const LIST = '/crm/leads'

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'crm'] })
    const { companyId } = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Satışçı', permissions: ['crm.lead.read', 'crm.lead.read-all', 'crm.lead.create', 'crm.lead.disqualify', 'contacts.partner.read', 'contacts.partner.read-all', 'contacts.partner.create'] },
      companyId
    )
    const sellerId = (await harness.dispatch<{ id: string }>('base.create-user.v1', SELLER, companyId)).id
    await harness.dispatch('base.set-user-roles.v1', { userId: sellerId, roleIds: [role.id] }, companyId)
    const adminId = (await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId)).find((u) => u.id !== sellerId)!.id
    const lead = (title: string, ownerId: string) =>
      harness.dispatch<{ id: string; version: number }>('crm.create-lead.v1', { title, companyName: 'Deniz', ownerId, disqualifyReason: 'Bütçe yok' }, companyId)
    await lead('Selin açık', sellerId)
    const lost = await lead('Selin elenmiş', sellerId)
    await harness.dispatch('crm.disqualify-lead.v1', { id: lost.id, version: lost.version }, companyId)
    await lead('Yönetici açık', adminId)
    const partner = (name: string, by: string) =>
      harness.dispatch('contacts.create-partner.v1', { kind: 'person', name, countryCode: 'DE', roles: ['customer'] }, companyId, by)
    await partner('Selin Carisi', sellerId)
    await partner('Yönetici Carisi', adminId)
    admin = harness.client()
    await admin.login(ADMIN.email, ADMIN.password)
    await admin.get('/')
    seller = harness.client()
    await seller.login(SELLER.email, SELLER.password)
    await seller.get('/')
  }, 120_000)
  afterAll(async () => harness?.close())

  const TITLES = ['Selin açık', 'Selin elenmiş', 'Yönetici açık']
  const shown = async (client: CookieClient, path: string) => {
    const { text } = await client.get(path)
    return { text, rows: TITLES.filter((t) => text.includes(t)), label: /Görünüm: <b>([^<]*)</.exec(text)?.[1] }
  }

  it('hazır görünümler süzer; sahip kolonu olmayan listede kaydı açan kişi sahibidir', async () => {
    expect(await shown(seller, LIST)).toMatchObject({ rows: TITLES, label: 'Tümü' })
    expect(await shown(seller, `${LIST}?mine=1`)).toMatchObject({ rows: ['Selin açık', 'Selin elenmiş'], label: 'Benim kayıtlarım' })
    expect(await shown(seller, `${LIST}?open=1`)).toMatchObject({ rows: ['Selin açık', 'Yönetici açık'], label: 'Açık kayıtlar' })
    const partners = (await seller.get('/contacts/partners?mine=1')).text
    expect([partners.includes('Selin Carisi'), partners.includes('Yönetici Carisi')]).toEqual([true, false])
    // Kayıt yoksa "ilk kaydı açın" değil, süzgeç sonucu boş denir.
    expect((await admin.get('/crm/opportunities?open=1')).text).toContain('Filtreye uyan kayıt yok.')
  })

  it('görünüm kaydedilir, varsayılan olur, paylaşılır ve silinir', async () => {
    expect((await shown(seller, LIST)).text).not.toContain('Bu görünümü kaydet')
    expect((await shown(seller, `${LIST}?open=1&mine=1`)).text).toContain('Bu görünümü kaydet')
    const saved = await seller.post('/views/crm.leads.index', { name: 'Bugünkü işim', state: 'open=1&page=3&mine=1', default: '1', shared: '1' })
    expect([saved.status, saved.headers.get('location')]).toEqual([303, `${LIST}?mine=1&open=1`])
    expect((await seller.get(LIST)).headers.get('location')).toBe(`${LIST}?mine=1&open=1`)
    expect(await shown(seller, `${LIST}?mine=1&open=1`)).toMatchObject({ rows: ['Selin açık'], label: 'Bugünkü işim' })
    expect(await shown(seller, `${LIST}?all=1`)).toMatchObject({ rows: TITLES, label: 'Tümü' })

    // Paylaşılan görünüm başkasında görünür ama onun varsayılanı olmaz; süzgeç bakan kişiye göre çalışır, silemez.
    expect((await admin.get(LIST)).status).toBe(200)
    const other = await shown(admin, `${LIST}?mine=1&open=1`)
    expect(other).toMatchObject({ rows: ['Yönetici açık'], label: 'Bugünkü işim' })
    expect(other.text).not.toContain('görünümünü sil')
    const remove = /action="(\/views\/[^"]+\/delete)"/.exec((await shown(seller, `${LIST}?mine=1&open=1`)).text)![1]!
    expect((await admin.post(remove)).status).toBe(404)

    // Aynı adla kaydetmek ikinci bir görünüm açmaz.
    await seller.post('/views/crm.leads.index', { name: 'Bugünkü işim', state: 'mine=1&open=1' })
    expect((await shown(seller, LIST)).text.match(/Bugünkü işim/g)).toHaveLength(1)
    expect((await seller.post(remove)).status).toBe(303)
    expect((await shown(seller, LIST)).text).not.toContain('Bugünkü işim')
  })

  it('listeyi açamayan kullanıcı görünüm de kaydedemez; boş ya da adsız görünüm reddedilir', async () => {
    expect((await seller.post('/views/base.users.index', { name: 'x', state: 'q=a' })).status).toBe(403)
    expect((await seller.post('/views/crm.leads.show', { name: 'x', state: 'q=a' })).status).toBe(404)
    expect((await seller.post('/views/crm.leads.index', { name: 'x', state: '' })).status).toBe(422)
    expect((await seller.post('/views/crm.leads.index', { name: ' ', state: 'mine=1' })).status).toBe(422)
  })
})
