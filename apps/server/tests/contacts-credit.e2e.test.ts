/**
 * contacts modülü, ikinci dilim: kredi limiti ve risk durumu, "yalnızca kendi müşterileri"
 * kayıt kuralı (kabul 3), içe/dışa aktarma (kabul 5) ve Cariler çalışma alanı.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const REP_A = { email: 'ayse@acme.test', password: 'Temsilci-Sifre-26A' }
const REP_B = { email: 'burak@acme.test', password: 'Temsilci-Sifre-26B' }

interface Partner {
  id: string
  code: string
  version: number
  riskStatus: string
  riskReason: string
  creditLimit: string | null
  creditLimitCurrency: string | null
  salesRepUserId: string | null
}

/** 1000+ geçerli VKN üretir (kontrol hanesi algoritması). */
function vkn(seed: number): string {
  const d = String(100000000 + seed)
    .padStart(9, '0')
    .slice(-9)
    .split('')
    .map(Number)
  let sum = 0
  for (let i = 0; i < 9; i++) {
    const t = (d[i]! + 9 - i) % 10
    let v = (t * 2 ** (9 - i)) % 9
    if (t !== 0 && v === 0) v = 9
    sum += v
  }
  return d.join('') + String((10 - (sum % 10)) % 10)
}

describe('Cariler · risk, kayıt kuralı, içe/dışa aktarma', () => {
  let harness: HttpHarness
  let companyId: string
  let repA: string
  let repB: string
  let taxOfficeCode: string

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      {
        name: 'Satış temsilcisi',
        permissions: ['contacts.partner.read', 'contacts.partner.create', 'contacts.partner.update'],
      },
      companyId
    )
    const user = async (name: string, u: typeof REP_A) =>
      (
        await harness.dispatch<{ id: string }>(
          'base.create-user.v1',
          { name, email: u.email, password: u.password, roleIds: [role.id] },
          companyId
        )
      ).id
    repA = await user('Ayşe Temsilci', REP_A)
    repB = await user('Burak Temsilci', REP_B)
    taxOfficeCode = (await harness.query<Array<{ code: string }>>('base.list-tax-offices.v1', {}, companyId))[0]!.code
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const partner = (name: string, over: Record<string, unknown> = {}) =>
    run<Partner>('contacts.create-partner.v1', {
      kind: 'company',
      name,
      countryCode: 'DE',
      foreignTaxId: `DE${name.length}${Math.random().toString().slice(2, 8)}`,
      roles: ['customer'],
      ...over,
    })

  it('kredi limiti tanımlanır ve kaldırılır; GetPartnerCredit yalnızca tanımı döner', async () => {
    const p = await partner('Kredi GmbH')
    const set = await run<{ creditLimit: string; currency: string }>('contacts.set-partner-credit-limit.v1', {
      id: p.id,
      creditLimit: '150000,5',
      currency: 'EUR',
    })
    expect(set).toMatchObject({ creditLimit: '150000.50', currency: 'EUR' })
    expect(await q('contacts.get-partner-credit.v1', { id: p.id })).toMatchObject({
      creditLimit: '150000.50',
      currency: 'EUR',
      riskStatus: 'normal',
    })
    await expect(run('contacts.set-partner-credit-limit.v1', { id: p.id, creditLimit: '100' })).rejects.toThrow(
      /Geçersiz girdi/
    )
    const cleared = await run<{ creditLimit: string | null }>('contacts.set-partner-credit-limit.v1', { id: p.id })
    expect(cleared.creditLimit).toBeNull()
  })

  it('risk durumu gerekçe ister, olay yayınlar ve temsilci izni olmadan değiştirilemez', async () => {
    const p = await partner('Risk GmbH', { salesRepUserId: repA })
    await expect(
      run('contacts.set-partner-risk-status.v1', { id: p.id, status: 'blocked', reason: '' })
    ).rejects.toThrow(/Geçersiz girdi/)
    await expect(
      run('contacts.set-partner-risk-status.v1', { id: p.id, status: 'watch', reason: 'Gecikmeli ödeme' }, repA)
    ).rejects.toThrow(/yetkiniz yok/)
    const watched = await run<{ riskStatus: string; riskReason: string }>('contacts.set-partner-risk-status.v1', {
      id: p.id,
      status: 'watch',
      reason: 'İki fatura 60 gün gecikti',
    })
    expect(watched).toMatchObject({ riskStatus: 'watch', riskReason: 'İki fatura 60 gün gecikti' })
    await expect(
      run('contacts.set-partner-risk-status.v1', { id: p.id, status: 'watch', reason: 'Tekrar izleme' })
    ).rejects.toThrow(/Geçersiz girdi/)
    const card = await q<Partner>('contacts.get-partner.v1', { id: p.id })
    expect(card.riskStatus).toBe('watch')
  })

  it('temsilci başka temsilcinin carisini listede göremez ve açamaz (kabul 3)', async () => {
    const mine = await partner('Ayşe Müşterisi', { salesRepUserId: repA })
    const other = await partner('Burak Müşterisi', { salesRepUserId: repB })
    const free = await partner('Atanmamış Müşteri')
    const listA = (await q<Array<{ id: string }>>('contacts.list-partners.v1', {}, repA)).map((p) => p.id)
    expect(listA).toContain(mine.id)
    expect(listA).toContain(free.id)
    expect(listA).not.toContain(other.id)
    await expect(q('contacts.get-partner.v1', { id: other.id }, repA)).rejects.toThrow(/başka bir satış temsilcisine/)
    // Yönetici (tüm izinler) hepsini görür.
    const all = (await q<Array<{ id: string }>>('contacts.list-partners.v1', {})).map((p) => p.id)
    expect(all).toEqual(expect.arrayContaining([mine.id, other.id, free.id]))

    const client = harness.client()
    expect((await client.login(REP_A.email, REP_A.password)).status).toBe(303)
    const page = await client.get('/contacts/partners')
    expect(page.text).toContain('Ayşe Müşterisi')
    expect(page.text).not.toContain('Burak Müşterisi')
    expect((await client.get(`/contacts/partners/${other.id}`)).status).toBe(403)
    expect((await client.get(`/contacts/partners/${mine.id}`)).status).toBe(200)
  })

  it('1.000 cari CSV ile içe aktarılır; hatalı satırlar satır numarasıyla döner (kabul 5)', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    expect((await client.get('/contacts/partners/import')).status).toBe(200)

    const header = 'Kod;Tür;Unvan;Roller;Ülke;VKN;Vergi dairesi kodu;Para birimi;Telefon;Etkin'
    const bad = [
      header,
      'IMP-1;Tüzel kişi;Hatalı VKN;Müşteri;TR;1234567801;' + taxOfficeCode + ';TRY;;Evet',
      'IMP-2;Uzaylı;Geçersiz tür;Müşteri;TR;' + vkn(1) + ';' + taxOfficeCode + ';TRY;;Evet',
      'IMP-3;Tüzel kişi;Rol yok;Bayi;TR;' + vkn(2) + ';' + taxOfficeCode + ';TRY;;Evet',
      'IMP-4;Tüzel kişi;Tekrar 1;Müşteri;TR;' + vkn(3) + ';' + taxOfficeCode + ';TRY;;Evet',
      'IMP-5;Tüzel kişi;Tekrar 2;Müşteri;TR;' + vkn(3) + ';' + taxOfficeCode + ';TRY;;Evet',
    ].join('\r\n')
    const rejected = await client.upload(
      '/contacts/partners/import',
      {},
      { field: 'file', name: 'cariler.csv', content: bad }
    )
    expect(rejected.status).toBe(422)
    for (const row of ['>2<', '>3<', '>4<', '>6<']) expect(rejected.text).toContain(row)
    expect(rejected.text).toContain('hiçbir kayıt yazılmadı')

    const lines = [header]
    for (let i = 1; i <= 1000; i++)
      lines.push(
        `;Tüzel kişi;Toplu Cari ${i} Ltd.;Müşteri, Tedarikçi;TR;${vkn(1000 + i)};${taxOfficeCode};TRY;+90 212 555 ${String(i).padStart(4, '0')};Evet`
      )
    const csv = '\uFEFF' + lines.join('\r\n')
    const checked = await client.upload(
      '/contacts/partners/import',
      { dryRun: '1' },
      { field: 'file', name: 'toplu.csv', content: csv }
    )
    expect(checked.status).toBe(200)
    expect(checked.text).toContain('1000 yeni cari açılacak')
    const before = (await q<unknown[]>('contacts.list-partners.v1', {})).length
    const done = await client.upload(
      '/contacts/partners/import',
      {},
      { field: 'file', name: 'toplu.csv', content: csv }
    )
    expect(done.status).toBe(200)
    expect(done.text).toContain('1000 yeni cari')
    expect((await q<unknown[]>('contacts.list-partners.v1', {})).length).toBe(before + 1000)
  }, 120_000)

  it('dışa aktarma Excel uyumlu CSV verir ve aynı dosya geri yüklenebilir', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    const res = await client.get('/contacts/partners/export?role=customer')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/csv')
    expect(res.headers.get('content-disposition')).toContain('cariler-')
    expect(res.text.startsWith('\uFEFF') || res.text.startsWith('Kod')).toBe(true)
    const [head, ...rows] = res.text
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n')
    expect(head!.split(';').slice(0, 3)).toEqual(['Kod', 'Tür', 'Unvan'])
    expect(rows.find((r) => r.includes('Toplu Cari 7 Ltd.'))).toContain("'+90 212 555 0007")
    expect(rows.length).toBeGreaterThan(1000)
    // Değişmeden geri yüklenince yeni cari açılmaz (kodlar eşleşir); 1.000 satır sınırı için ilk 200 satır.
    await client.get('/contacts/partners/import')
    const again = await client.upload(
      '/contacts/partners/import',
      { dryRun: '1' },
      { field: 'file', name: 'geri.csv', content: [head, ...rows.slice(0, 200)].join('\r\n') }
    )
    expect(again.status).toBe(200)
    expect(again.text).toContain('0 yeni cari açılacak, 0 cari güncellenecek, 200 cari değişmeden kalacak')
  }, 60_000)

  it('çalışma alanı riskli, eksik bilgili ve mükerrer şüpheli carileri gösterir', async () => {
    await partner('Mükerrer Ticaret A.Ş.', { phone: '0216 444 00 11' })
    await partner('MÜKERRER TİCARET LTD. ŞTİ.')
    const ws = await q<{
      counts: Record<string, number>
      risky: Array<{ name: string }>
      duplicateSuspects: Array<{ reason: string; partners: Array<{ name: string }> }>
    }>('contacts.get-partner-workspace.v1', {})
    expect(ws.risky.map((p) => p.name)).toContain('Risk GmbH')
    expect(ws.counts.missingInfo).toBeGreaterThan(0)
    const dup = ws.duplicateSuspects.find((g) => g.reason === 'Aynı unvan')
    expect(dup?.partners.map((p) => p.name).sort()).toEqual(['MÜKERRER TİCARET LTD. ŞTİ.', 'Mükerrer Ticaret A.Ş.'])

    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    const page = await client.get('/contacts/workspace')
    expect(page.status).toBe(200)
    expect(page.text).toContain('Mükerrer şüphesi')
    expect(page.text).toContain('Risk GmbH')
  })

  it('cari ayarları: zorunlu telefon, varsayılan kredi limiti ve belirlenmiş alıcı', async () => {
    const before = await q<{ version: number; riskBehavior: string }>('contacts.get-settings.v1', {})
    expect(before).toMatchObject({ version: 0, riskBehavior: 'warn' })
    await run('contacts.update-settings.v1', {
      version: 0,
      requirePhone: true,
      requireEmail: false,
      duplicateByName: true,
      duplicateByPhone: true,
      duplicateByEmail: true,
      defaultCreditLimit: '50000',
      defaultCreditCurrency: 'TRY',
      riskBehavior: 'block',
      riskNotifyUserIds: [repB],
    })
    await expect(partner('Telefonsuz GmbH')).rejects.toThrow(/Geçersiz girdi/)
    const p = await partner('Telefonlu GmbH', { phone: '+49 30 1234567', isDesignatedBuyer: true })
    expect(p).toMatchObject({ creditLimit: '50000.00', creditLimitCurrency: 'TRY' })
    expect(await q('contacts.get-partner-tax-profile.v1', { id: p.id })).toMatchObject({ isDesignatedBuyer: true })
    const prospect = await partner('Aday GmbH', { phone: '1', roles: ['prospect'] })
    expect(prospect.creditLimit).toBeNull()
    const after = await q<{ version: number; riskBehavior: string; riskNotifyUserIds: string[] }>(
      'contacts.get-settings.v1',
      {}
    )
    expect(after).toMatchObject({ version: 1, riskBehavior: 'block', riskNotifyUserIds: [repB] })
    // Eski sürümle kaydetme reddedilir.
    await expect(run('contacts.update-settings.v1', { ...after, version: 0, requirePhone: false })).rejects.toThrow()
    await run('contacts.update-settings.v1', { ...after, requirePhone: false, defaultCreditLimit: undefined })

    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    const page = await client.get('/contacts/settings')
    expect(page.status).toBe(200)
    expect(page.text).toContain('Mükerrer kontrolü')
  })

  it('cari silinir; temsilci silme izni olmadan silemez', async () => {
    const p = await partner('Silinecek GmbH', { phone: '1' })
    await run('contacts.save-partner-person.v1', { partnerId: p.id, name: 'Kişi Bir' })
    await expect(run('contacts.delete-partner.v1', { id: p.id }, repA)).rejects.toThrow(/yetkiniz yok/)
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    const confirm = await client.get(`/contacts/partners/${p.id}/delete`)
    expect(confirm.status).toBe(200)
    expect(confirm.text).toContain('geri alınamaz')
    const done = await client.post(`/contacts/partners/${p.id}/delete`)
    expect(done.status).toBe(303)
    await expect(q('contacts.get-partner.v1', { id: p.id })).rejects.toThrow(/bulunamadı/)
  })
})
