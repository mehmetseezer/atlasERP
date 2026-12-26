/** Cari segmentleri, KVKK ve ileti izin kayıtları, toplu güncelleme (Modül Kitapçığı contacts, v1.1). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Partner {
  id: string
  version: number
  groupId: string | null
  paymentTermCustomerId: string | null
  segmentIds: string[]
  people: Array<{ id: string }>
}
interface Consent {
  id: string
  type: string
  granted: boolean
  current: boolean
  documentName: string
  note: string
}

describe('Cariler · segment, izin ve toplu güncelleme', () => {
  let harness: HttpHarness
  let companyId: string
  let taxOfficeId: string
  let termId: string
  let vip: string
  let bayi: string
  let first: Partner
  let second: Partner

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const partner = (id: string) => q<Partner>('contacts.get-partner.v1', { id })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    termId = (await q<Array<{ id: string }>>('base.list-payment-terms.v1', {}))[0]!.id
    vip = (await run<{ id: string }>('contacts.create-segment.v1', { name: 'VIP' })).id
    bayi = (await run<{ id: string }>('contacts.create-segment.v1', { name: 'Bayi' })).id
    const company = (name: string, taxNumber: string, segmentIds: string[]) =>
      run<Partner>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'TR', taxNumber, taxOfficeId, roles: ['customer'], segmentIds })
    first = await company('Alfa Ltd', '1234567808', [vip])
    second = await company('Beta Ltd', '1234578925', [])
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('segment karta yazılır, listeyi süzer ve kullanılırken silinemez', async () => {
    expect((await partner(first.id)).segmentIds).toEqual([vip])
    const page = await q<{ rows: Array<{ id: string }> }>('contacts.page-partners.v1', { segmentId: vip, grid: { page: 1, perPage: 50, q: '', field: '', mine: false } })
    expect(page.rows.map((r) => r.id)).toEqual([first.id])
    await expect(run('contacts.delete-segment.v1', { id: vip })).rejects.toThrow(/kullanılıyor/)
  })

  it('izin kaydı silinmez: geri alma yeni kayıttır, geçerli durum son kayıttır', async () => {
    const record = (over: Record<string, unknown>) =>
      run<{ id: string }>('contacts.record-consent.v1', { partnerId: first.id, type: 'marketing_email', granted: true, grantedAt: '2026-01-10', channel: 'web', ...over })
    await record({})
    await record({ granted: false, grantedAt: '2026-03-01', channel: 'email', note: 'E-postayla istedi' })
    await record({ type: 'disclosure', channel: 'form' })
    await expect(record({ type: 'disclosure', granted: false })).rejects.toThrow(/Geçersiz/)
    await expect(record({ grantedAt: '2999-01-01' })).rejects.toThrow(/Geçersiz/)
    const rows = await q<Consent[]>('contacts.list-partner-consents.v1', { partnerId: first.id })
    expect(rows.map((r) => [r.type, r.granted, r.current])).toEqual([
      ['marketing_email', false, true],
      ['disclosure', true, true],
      ['marketing_email', true, false],
    ])
    const status = await q<Array<{ partnerId: string; state: Record<string, boolean | null> }>>('contacts.list-consent-status.v1', { partnerIds: [first.id] })
    expect(status).toEqual([
      expect.objectContaining({ partnerId: first.id, state: { disclosure: true, marketing_email: false, marketing_sms: null, marketing_call: null } }),
    ])
  })

  it('kanıt belgesi karttan yüklenir ve indirilir; anonimleştirmede belge ve not silinir', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const person = await run<Partner>('contacts.create-partner.v1', { kind: 'person', name: 'Ayşe Yılmaz', countryCode: 'TR', nationalId: '10000000146', roles: ['customer'] })
    const card = `/contacts/partners/${person.id}`
    const form = { type: 'marketing_sms', granted: 'true', grantedAt: '2026-02-01', channel: 'form', note: 'Mağazada imzaladı' }
    const pdf = new TextEncoder().encode('%PDF-1.4')
    const sent = await client.upload(`${card}/consents`, form, { field: 'document', name: 'riza.pdf', content: pdf })
    expect(sent.status).toBe(303)
    const [row] = await q<Consent[]>('contacts.list-partner-consents.v1', { partnerId: person.id })
    expect(row).toMatchObject({ type: 'marketing_sms', granted: true, documentName: 'riza.pdf' })
    const shown = await client.get(card)
    expect(shown.text).toContain('riza.pdf')
    expect((await client.get(`/contacts/consents/${row!.id}/document`)).text).toContain('%PDF')
    const bad = await client.upload(`${card}/consents`, { ...form, grantedAt: '' }, { field: 'document', name: 'riza.pdf', content: pdf })
    expect(bad.status).toBe(422)
    await run('contacts.anonymize-partner.v1', { id: person.id, reason: 'Talep' })
    expect((await q<Consent[]>('contacts.list-partner-consents.v1', { partnerId: person.id }))[0]).toMatchObject({ granted: true, documentName: '', note: '' })
    expect((await client.get(`/contacts/consents/${row!.id}/document`)).status).toBe(404)
  })

  it('toplu güncelleme yalnızca seçilen alanları değiştirir; değişmiş kayıt nedeniyle listelenir', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const list = await client.get(`/contacts/customers?segment=${vip}`)
    expect(list.text).toContain('Alfa Ltd')
    expect(list.text).not.toContain('Beta Ltd')
    expect(list.text).toContain('Toplu güncelle')
    first = await partner(first.id)
    second = await partner(second.id)
    const picks = { [`pick_${first.id}`]: String(first.version), [`pick_${second.id}`]: String(second.version) }
    const done = await client.post('/contacts/partners/bulk', { ...picks, paymentTermCustomerId: termId, addSegmentId: bayi, back: 'role=customer' })
    expect(done.status).toBe(303)
    expect(done.headers.get('location')).toContain('/contacts/customers?done=2')
    expect(await partner(first.id)).toMatchObject({ paymentTermCustomerId: termId, segmentIds: expect.arrayContaining([vip, bayi]) })
    // Eski sürümle ikinci deneme: kayıtlar değişmez, nedeni yazılır.
    const stale = await client.post('/contacts/partners/bulk', { ...picks, paymentTermCustomerId: 'clear' })
    expect(stale.status).toBe(422)
    expect(stale.text).toContain('Liste açıldıktan sonra değiştirilmiş')
    const fresh = await partner(second.id)
    await client.post('/contacts/partners/bulk', { [`pick_${second.id}`]: String(fresh.version), paymentTermCustomerId: 'clear', removeSegmentId: bayi })
    expect(await partner(second.id)).toMatchObject({ paymentTermCustomerId: null, segmentIds: [] })
    const empty = await client.post('/contacts/partners/bulk', { [`pick_${second.id}`]: '1' })
    expect(empty.text).toContain('değişecek bir alan seçin')
  })

  it('izin listesi ve segment ekranları açılır', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    expect((await client.get('/contacts/consents')).text).toContain('Geri alındı')
    const none = await client.get('/contacts/consents?type=disclosure&state=no')
    expect(none.text).toContain('Beta Ltd')
    expect(none.text).not.toContain('Alfa Ltd')
    expect((await client.get(`/contacts/segments/${vip}`)).text).toContain('Segmentteki cariler')
  })
})
