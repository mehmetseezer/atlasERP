/**
 * contacts modülü (Modül Kitapçığı contacts): cari kartı, vergi kimliği ve tekillik kuralları,
 * adres, iletişim kişisi, banka hesabı ve cari grupları; ekranların açıldığı da denetlenir.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const VKN = ['1234567808', '1234578925', '1234590042']
const TCKN = '10000000146'
const IBAN = 'TR33 0006 1005 1978 6457 8413 26'

interface Partner {
  id: string
  code: string
  version: number
  roles: string[]
  isActive: boolean
}
interface Detail extends Partner {
  addresses: Array<{ id: string; type: string; isDefault: boolean }>
  people: Array<{ id: string; name: string; isPrimary: boolean }>
  bankAccounts: Array<{ id: string; iban: string; isDefault: boolean }>
  missingInfo: string[]
}

describe('Cariler', () => {
  let harness: HttpHarness
  let companyId: string
  let taxOfficeId: string
  let termId: string
  let bankId: string
  let cityCode: string
  let districtId: string

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    taxOfficeId = (await harness.query<Array<{ id: string }>>('base.list-tax-offices.v1', {}, companyId))[0]!.id
    termId = (await harness.query<Array<{ id: string }>>('base.list-payment-terms.v1', {}, companyId))[0]!.id
    bankId = (await harness.query<Array<{ id: string }>>('base.list-banks.v1', {}, companyId))[0]!.id
    cityCode = 'TR-34'
    districtId = (await harness.query<Array<{ id: string }>>('base.list-districts.v1', { cityCode }, companyId))[0]!.id
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const company = (over: Record<string, unknown> = {}) => ({
    kind: 'company',
    name: 'Delta Gıda San. ve Tic. A.Ş.',
    countryCode: 'TR',
    taxNumber: VKN[0],
    taxOfficeId,
    roles: ['customer'],
    ...over,
  })

  it('cari kodunu seriden verir ve kartı açar', async () => {
    const p = await run<Partner>('contacts.create-partner.v1', company({ paymentTermCustomerId: termId }))
    expect(p.code).toBe('CR-000001')
    expect(p.roles).toEqual(['customer'])
    const detail = await q<Detail>('contacts.get-partner.v1', { id: p.id })
    expect(detail.missingInfo.join(' ')).toContain('Fatura adresi yok')
  })

  it('aynı VKN ile ikinci etkin cari açılamaz; hata mevcut kartı söyler (kabul 1)', async () => {
    await expect(run('contacts.create-partner.v1', company({ name: 'Delta Kopya' }))).rejects.toThrow(
      /Bu VKN ile açılmış etkin bir cari var: CR-000001/
    )
  })

  it('geçersiz VKN, TCKN ve eksik vergi dairesi alan bazında reddedilir (kabul 2, kural 2)', async () => {
    await expect(run('contacts.create-partner.v1', company({ taxNumber: '1234567801' }))).rejects.toThrow(
      /Geçersiz girdi/
    )
    await expect(
      run('contacts.create-partner.v1', company({ taxNumber: VKN[1], taxOfficeId: undefined }))
    ).rejects.toThrow(/Geçersiz girdi/)
    await expect(
      run('contacts.create-partner.v1', {
        kind: 'person',
        name: 'Ali Veli',
        countryCode: 'TR',
        roles: ['customer'],
        nationalId: '12345678901',
      })
    ).rejects.toThrow(/Geçersiz girdi/)
    const person = await run<Partner>('contacts.create-partner.v1', {
      kind: 'person',
      name: 'Ali Veli',
      countryCode: 'TR',
      roles: ['supplier'],
      nationalId: TCKN,
    })
    expect(person.code).toBe('CR-000002')
  })

  it('yurt dışı caride VKN aranmaz', async () => {
    const p = await run<Partner>('contacts.create-partner.v1', {
      kind: 'company',
      name: 'Müller GmbH',
      countryCode: 'DE',
      foreignTaxId: 'DE123456789',
      roles: ['supplier'],
      currencyCode: 'EUR',
      incoterm: 'EXW',
    })
    expect(p.code).toBe('CR-000003')
  })

  it('adres, kişi ve banka hesabı ekler; ilk kayıt varsayılan olur, IBAN doğrulanır', async () => {
    const [p] = await q<Partner[]>('contacts.find-partners.v1', { text: 'delta' })
    const before = await q<Detail>('contacts.get-partner.v1', { id: p!.id })
    await run('contacts.save-partner-address.v1', {
      partnerId: p!.id,
      type: 'invoice',
      line1: 'Atatürk Cad. No:1',
      countryCode: 'TR',
      cityCode,
      districtId,
    })
    await expect(
      run('contacts.save-partner-address.v1', { partnerId: p!.id, type: 'delivery', line1: 'Depo', countryCode: 'TR' })
    ).rejects.toThrow(/Geçersiz girdi/)
    await run('contacts.save-partner-person.v1', { partnerId: p!.id, name: 'Ayşe Kaya', roles: ['purchasing'] })
    await run('contacts.save-partner-person.v1', { partnerId: p!.id, name: 'Mehmet Demir', isPrimary: true })
    await expect(
      run('contacts.save-partner-bank-account.v1', {
        partnerId: p!.id,
        iban: 'TR33 0006 1005 1978 6457 8413 27',
        currencyCode: 'TRY',
      })
    ).rejects.toThrow(/Geçersiz girdi/)
    await run('contacts.save-partner-bank-account.v1', { partnerId: p!.id, iban: IBAN, currencyCode: 'TRY', bankId })

    const d = await q<Detail>('contacts.get-partner.v1', { id: p!.id })
    expect(d.addresses).toHaveLength(1)
    expect(d.addresses[0]!.isDefault).toBe(true)
    expect(d.missingInfo.join(' ')).not.toContain('Fatura adresi')
    expect(d.people.map((x) => [x.name, x.isPrimary])).toEqual([
      ['Mehmet Demir', true],
      ['Ayşe Kaya', false],
    ])
    expect(d.bankAccounts[0]!.iban).toBe('TR330006100519786457841326')
    expect(d.version).toBeGreaterThan(before.version)
  })

  it('TCKN, IBAN ve hesap no diskte şifrelidir; TCKN yalnızca tam numarayla bulunur ve mükerrer açılamaz', async () => {
    const db = new Database(harness.dbFile, { readonly: true })
    const people = db.prepare(`SELECT national_id, national_id_index FROM contacts_partners WHERE national_id <> ''`).all() as Array<Record<string, string>>
    const banks = db.prepare('SELECT iban FROM contacts_bank_accounts').all() as Array<{ iban: string }>
    db.close()
    expect(people).toHaveLength(1)
    expect(people[0]!.national_id).toMatch(/^enc1:/)
    expect(people[0]!.national_id_index).toBeTruthy()
    expect(banks.every((b) => b.iban.startsWith('enc1:'))).toBe(true)
    const search = async (term: string) => {
      const page = await q<{ total: number }>('contacts.page-partners.v1', { grid: { page: 1, perPage: 50, field: 'taxId', term } })
      return [page.total, (await q<Partner[]>('contacts.find-partners.v1', { text: term })).length]
    }
    expect(await search(TCKN)).toEqual([1, 1])
    expect(await search(TCKN.slice(0, 6))).toEqual([0, 0])
    await expect(
      run('contacts.create-partner.v1', { kind: 'person', name: 'Başka Kişi', countryCode: 'TR', roles: ['customer'], nationalId: TCKN })
    ).rejects.toThrow(/Bu TCKN ile açılmış etkin bir cari var/)
  })

  it('pasif cari arama sonucunda çıkmaz ve aynı VKN ile yeni cari açılabilir', async () => {
    const [p] = await q<Partner[]>('contacts.find-partners.v1', { text: 'CR-000001' })
    const d = await q<Detail>('contacts.get-partner.v1', { id: p!.id })
    await run('contacts.update-partner.v1', {
      ...company({ paymentTermCustomerId: termId }),
      id: d.id,
      version: d.version,
      code: d.code,
      isActive: false,
    })
    expect(await q<Partner[]>('contacts.find-partners.v1', { text: 'CR-000001' })).toHaveLength(0)
    const again = await run<Partner>('contacts.create-partner.v1', company({ name: 'Delta Yeni' }))
    expect(again.code).toBe('CR-000004')
  })

  it('cari grubu döngüye izin vermez', async () => {
    const a = await run<{ id: string; version: number }>('contacts.create-partner-group.v1', {
      code: 'BAYI',
      name: 'Bayiler',
    })
    const b = await run<{ id: string }>('contacts.create-partner-group.v1', {
      code: 'BAYI-IST',
      name: 'İstanbul bayileri',
      parentId: a.id,
    })
    await expect(
      run('contacts.update-partner-group.v1', {
        id: a.id,
        version: a.version,
        code: 'BAYI',
        name: 'Bayiler',
        parentId: b.id,
      })
    ).rejects.toThrow(/Geçersiz girdi/)
  })

  it('ekranlar açılır: listeler, kart, alt kayıt formları ve gruplar', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    const list = await client.get('/contacts/partners')
    expect(list.status).toBe(200)
    expect(list.text).toContain('Delta Yeni')
    expect((await client.get('/contacts/customers')).text).not.toContain('Müller GmbH')
    expect((await client.get('/contacts/suppliers')).text).toContain('Müller GmbH')
    const [p] = await q<Partner[]>('contacts.find-partners.v1', { text: 'Delta Yeni' })
    const card = await client.get(`/contacts/partners/${p!.id}`)
    expect(card.status).toBe(200)
    expect(card.text).toContain('Ticari koşullar')
    for (const path of ['addresses', 'people', 'bank-accounts'])
      expect((await client.get(`/contacts/partners/${p!.id}/${path}/new`)).status).toBe(200)
    expect((await client.get('/contacts/partners/new')).status).toBe(200)
    expect((await client.get('/contacts/groups')).text).toContain('İstanbul bayileri')

    // Mükerrer VKN formdan girilince mevcut kartın bağlantısı gösterilir.
    await client.get('/contacts/partners/new')
    const dup = await client.post('/contacts/partners', {
      'kind': 'company',
      'name': 'Delta Tekrar',
      'countryCode': 'TR',
      'taxNumber': VKN[0]!,
      taxOfficeId,
      'roles[]': 'customer',
    })
    expect(dup.status).toBe(422)
    expect(dup.text).toContain('Mevcut cari kartını aç')
  })

  it('KVKK: gerçek kişi kartı anonimleştirilir; ad, telefon, e-posta maskelenir, kart salt okunur olur (kabul 6)', async () => {
    const [person] = await q<Partner[]>('contacts.find-partners.v1', { text: 'Ali Veli' })
    await run('contacts.save-partner-address.v1', {
      partnerId: person!.id,
      type: 'invoice',
      line1: 'Gizli Sok. No:5',
      countryCode: 'TR',
      cityCode,
      districtId,
    })
    await run('contacts.save-partner-person.v1', { partnerId: person!.id, name: 'Veli Ali', email: 'veli@ornek.com' })
    const [company] = await q<Partner[]>('contacts.find-partners.v1', { text: 'Delta Yeni' })
    await expect(run('contacts.anonymize-partner.v1', { id: company!.id, reason: 'Talep' })).rejects.toThrow(
      /yalnızca gerçek kişi/
    )
    await expect(run('contacts.anonymize-partner.v1', { id: person!.id })).rejects.toThrow(/Geçersiz girdi/)
    const done = await run<Partner & { name: string; nationalId: string; anonymizedAt: string; isActive: boolean }>(
      'contacts.anonymize-partner.v1',
      { id: person!.id, reason: 'İlgili kişinin silme talebi' }
    )
    expect(done.name).toBe(`Anonim kişi #${done.code}`)
    expect(done.nationalId).toBe('*********46')
    expect(done.isActive).toBe(false)
    expect(done.anonymizedAt).toBeTruthy()
    const d = await q<
      {
        name: string
        email: string
        phone: string
        people: Array<{ name: string; email: string }>
        addresses: Array<{ line1: string }>
      }
    >('contacts.get-partner.v1', { id: person!.id })
    expect([d.name, d.email, d.phone]).toEqual([`Anonim kişi #${done.code}`, '', ''])
    expect(d.people.map((x) => [x.name, x.email])).toEqual([['Anonim kişi', '']])
    expect(d.addresses.map((a) => a.line1)).toEqual(['-'])
    // Salt okunur: güncelleme, alt kayıt ve ikinci anonimleştirme reddedilir.
    await expect(run('contacts.save-partner-person.v1', { partnerId: person!.id, name: 'Yeniden' })).rejects.toThrow(
      /Anonimleştirilmiş/
    )
    await expect(run('contacts.anonymize-partner.v1', { id: person!.id, reason: 'x' })).rejects.toThrow(/zaten/)
    // Kart açılmaya devam eder; ekranda bilgilendirme görünür.
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const card = await client.get(`/contacts/partners/${person!.id}`)
    expect(card.status).toBe(200)
    expect(card.text).toContain('KVKK gereği anonimleştirildi')
    expect(card.text).not.toContain('Ali Veli')
  })
})
