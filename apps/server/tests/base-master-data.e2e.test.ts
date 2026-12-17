/**
 * Base genel ana veri (Base "Genel ana veri", iş kuralı 5): hazır gelen ülke, il, ilçe ve ölçü
 * birimi listeleri; aynı kategoride birim çevrimi; vergi dairesi, banka ve birim tanımları.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

interface City {
  code: string
  plateCode: string
  name: string
}
interface Converted {
  quantity: string
  unit: string
  scale: number
}

describe('Base genel ana veri', () => {
  let harness: HttpHarness
  let companyId: string
  let plainUserId: string

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: 'admin@acme.test', password: 'Yonetici-Parola-1' },
    })
    companyId = setup.companyId
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Ana veri okuyucu', permissions: ['base.master-data.read'] },
      companyId
    )
    plainUserId = (
      await harness.dispatch<{ id: string }>(
        'base.create-user.v1',
        { name: 'Okuyucu', email: 'okur@acme.test', password: 'Okuyucu-Parola-26', roleIds: [role.id] },
        companyId
      )
    ).id
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const convert = (quantity: string, from: string, to: string) =>
    harness.query<Converted>('base.convert-quantity.v1', { quantity, from, to })

  it('ülke, il ve ilçe listeleri hazır gelir', async () => {
    const countries = await harness.query<Array<{ code: string; name: string }>>('base.list-countries.v1', {})
    expect(countries).toHaveLength(250)
    expect(countries.find((c) => c.code === 'TR')?.name).toBe('Türkiye')
    expect(countries.find((c) => c.code === 'US')?.name).toBe('Amerika Birleşik Devletleri')

    const cities = await harness.query<City[]>('base.list-cities.v1', {})
    expect(cities).toHaveLength(81)
    expect(cities[0]).toMatchObject({ code: 'TR-01', plateCode: '01', name: 'Adana' })
    expect(cities.find((c) => c.plateCode === '34')?.name).toBe('İstanbul')

    const districts = await harness.query<Array<{ name: string }>>('base.list-districts.v1', { cityCode: 'TR-34' })
    expect(districts).toHaveLength(39)
    expect(districts.map((d) => d.name)).toContain('Kadıköy')
    let total = 0
    for (const city of cities) {
      total += (await harness.query<unknown[]>('base.list-districts.v1', { cityCode: city.code })).length
    }
    expect(total).toBe(973)

    const banks = await harness.query<Array<{ eftCode: string; name: string }>>('base.list-banks.v1', {})
    expect(banks).toHaveLength(70)
    expect(banks.find((b) => b.eftCode === '0046')?.name).toBe('AKBANK T.A.Ş.')
    expect(banks.find((b) => b.eftCode === '0010')?.name).toBe('T.C. ZİRAAT BANKASI A.Ş.')

    const offices = await harness.query<Array<{ code: string; name: string; cityCode: string }>>(
      'base.list-tax-offices.v1',
      {}
    )
    expect(offices).toHaveLength(860)
    expect(offices.find((o) => o.code === '34251')).toMatchObject({ name: 'Beşiktaş Vergi Dairesi', cityCode: 'TR-34' })
    const adana = await harness.query<unknown[]>('base.list-tax-offices.v1', { cityCode: 'TR-01' })
    expect(adana).toHaveLength(17)
  })

  it('aynı kategorideki birimler arasında çevrim yapılır, sonuç hedef birimin basamağına yuvarlanır', async () => {
    expect(await convert('1500', 'GRM', 'KGM')).toEqual({ quantity: '1.500', unit: 'KGM', scale: 3 })
    expect(await convert('2.5', 'TNE', 'KGM')).toEqual({ quantity: '2500.000', unit: 'KGM', scale: 3 })
    expect((await convert('1', 'DZN', 'C62')).quantity).toBe('12')
    expect((await convert('90', 'MIN', 'HUR')).quantity).toBe('1.50')
    expect((await convert('0.0005', 'KGM', 'GRM')).quantity).toBe('0.50')
    expect((await convert('1', 'DAA', 'MTK')).quantity).toBe('1000.00')
    // Miligramın basamağı 0: 4.5 mg yarım-yukarı 5 mg olur.
    expect((await convert('4.5', 'MGM', 'MGM')).quantity).toBe('5')
    // Tek seferde yuvarlama: 0.0014999 kg = 1.4999 g → 1.50 g (önce 3 basamağa yuvarlansaydı 1.000 kg → 1.00 g çıkardı)
    expect((await convert('0.0014999', 'KGM', 'GRM')).quantity).toBe('1.50')
    expect((await convert('3', 'BX', 'BX')).quantity).toBe('3')
  })

  it('kategoriler arası ve ambalaj birimleri arasında genel çevrim reddedilir', async () => {
    await expect(convert('1', 'KGM', 'MTR')).rejects.toThrow(/Farklı kategorideki birimler/)
    await expect(convert('1', 'BX', 'PA')).rejects.toThrow(/genel çevrim yoktur/)
    await expect(convert('1', 'ZZZ', 'KGM')).rejects.toThrow(/Ölçü birimi bulunamadı/)
    await expect(convert('bir', 'KGM', 'GRM')).rejects.toThrow(/Geçersiz girdi/)
  })

  it('vergi dairesi tanımlanır; kod benzersizdir, il listede olmalıdır', async () => {
    const created = await harness.dispatch<{ id: string; cityName: string; version: number }>(
      'base.create-tax-office.v1',
      { code: '034999', name: 'Deneme Vergi Dairesi', cityCode: 'TR-34' },
      companyId
    )
    expect(created.cityName).toBe('İstanbul')
    await expect(
      harness.dispatch('base.create-tax-office.v1', { code: '034999', name: 'Başka' }, companyId)
    ).rejects.toThrow(/zaten var/)
    await expect(
      harness.dispatch('base.create-tax-office.v1', { code: '035000', name: 'X', cityCode: 'TR-99' }, companyId)
    ).rejects.toThrow(/Geçersiz il/)
    await expect(harness.dispatch('base.create-tax-office.v1', { code: 'ABC', name: 'X' }, companyId)).rejects.toThrow(
      /Geçersiz girdi/
    )
    const updated = await harness.dispatch<{ name: string; version: number }>(
      'base.update-tax-office.v1',
      { id: created.id, version: created.version, code: '034999', name: 'Deneme VD' },
      companyId
    )
    expect(updated).toMatchObject({ name: 'Deneme VD', version: 2 })
    const list = await harness.query<Array<{ code: string }>>('base.list-tax-offices.v1', { cityCode: 'TR-34' })
    expect(list.map((t) => t.code)).toContain('034999')
    expect(list).toHaveLength(66) // GİB listesindeki 65 İstanbul vergi dairesi + 1 yeni
  })

  it('banka tanımlanır; SWIFT büyük harfe çevrilir ve biçimi denetlenir', async () => {
    const bank = await harness.dispatch<{ swift: string }>(
      'base.create-bank.v1',
      { eftCode: '0999', name: 'Deneme Bankası', swift: 'dnmbtris' },
      companyId
    )
    expect(bank.swift).toBe('DNMBTRIS')
    await expect(
      harness.dispatch('base.create-bank.v1', { eftCode: '0999', name: 'Başka' }, companyId)
    ).rejects.toThrow(/zaten var/)
    await expect(
      harness.dispatch('base.create-bank.v1', { eftCode: '0998', name: 'X', swift: 'KISA' }, companyId)
    ).rejects.toThrow(/Geçersiz girdi/)
  })

  it('özel ölçü birimi tanımlanır; oranı sonradan değişmez, referans birim pasife alınamaz', async () => {
    const dtn = await harness.dispatch<{ code: string; version: number }>(
      'base.create-uom.v1',
      { code: 'dtn', categoryCode: 'weight', name: 'Kental', factorNumerator: 100, factorDenominator: 1, rounding: 3 },
      companyId
    )
    expect(dtn.code).toBe('DTN')
    expect((await convert('2', 'DTN', 'TNE')).quantity).toBe('0.200')
    await expect(
      harness.dispatch(
        'base.create-uom.v1',
        { code: 'KL', categoryCode: 'packaging', name: 'Kasa', factorNumerator: 12, factorDenominator: 1 },
        companyId
      )
    ).rejects.toThrow(/oran tanımlanmaz/)
    const kgm = await harness.query<{ version: number }>('base.get-uom.v1', { code: 'KGM' })
    await expect(
      harness.dispatch('base.update-uom.v1', { code: 'KGM', version: kgm.version, isActive: false }, companyId)
    ).rejects.toThrow(/referans birimi pasife alınamaz/)
    const renamed = await harness
      .dispatch<{ name: string; factor: { numerator: number } }>(
        'base.update-uom.v1',
        { code: 'DTN', version: dtn.version, name: 'Desiton', factorNumerator: 7 },
        companyId
      )
      .catch((error: Error) => error)
    // Oran alanı güncelleme sözleşmesinde yoktur: bilinmeyen alan yok sayılır, oran değişmez.
    expect(renamed).not.toBeInstanceOf(Error)
    expect((renamed as { name: string; factor: { numerator: number } }).factor.numerator).toBe(100)
  })

  it('ana veri tanımlamak için yetki gerekir', async () => {
    await expect(
      harness.dispatch('base.create-bank.v1', { eftCode: '0997', name: 'Yetkisiz' }, companyId, plainUserId)
    ).rejects.toThrow(/yetki|Authorization|izin/i)
    // Referans listeler herkese açıktır.
    expect(await harness.query<unknown[]>('base.list-cities.v1', {}, companyId, plainUserId)).toHaveLength(81)
  })

  it('ekranlar: iller, vergi daireleri, bankalar ve ölçü birimleri uçtan uca çalışır', async () => {
    const client = harness.client()
    expect((await client.login('admin@acme.test', 'Yonetici-Parola-1')).status).toBe(303)
    const home = await client.get('/')
    expect(home.text).toContain('Genel ana veri')

    const geo = await client.get('/base/geo')
    expect(geo.status).toBe(200)
    expect(geo.text).toContain('Adana')
    expect((await client.get('/base/geo?tab=countries')).text).toContain('Türkiye')
    const istanbul = await client.get('/base/geo/cities/TR-34')
    expect(istanbul.status).toBe(200)
    expect(istanbul.text).toContain('Kadıköy')

    await client.get('/base/tax-offices/new')
    const badOffice = await client.post('/base/tax-offices', { code: 'AB', name: 'Hatalı', cityCode: 'TR-34' })
    expect(badOffice.status).toBe(422)
    const office = await client.post('/base/tax-offices', {
      code: '34998',
      name: 'Deneme Kozyatağı',
      cityCode: 'TR-34',
    })
    expect(office.status).toBe(303)
    expect((await client.get(office.headers.get('location')!)).text).toContain('Vergi dairesi kaydedildi.')
    const offices = await client.get('/base/tax-offices?city=TR-34')
    expect(offices.text).toContain('Deneme Kozyatağı')
    expect(offices.text).toContain('Beşiktaş Vergi Dairesi')
    expect(offices.text).not.toContain('@!component')

    await client.get('/base/banks/new')
    const bank = await client.post('/base/banks', { eftCode: '0990', name: 'Örnek Bank', swift: 'orntrisx' })
    expect(bank.status).toBe(303)
    const bankPage = await client.get(bank.headers.get('location')!)
    expect(bankPage.text).toContain('Banka kaydedildi.')
    expect(bankPage.text).toContain('ORNTRISX')
    const dupBank = await client.post('/base/banks', { eftCode: '0990', name: 'Kopya' })
    expect(dupBank.status).toBe(422)

    const uoms = await client.get('/base/uoms')
    expect(uoms.status).toBe(200)
    expect(uoms.text).toContain('1 TNE = 1000 KGM')
    expect(uoms.text).not.toContain('@!component')
    const kgm = await client.get('/base/uoms/KGM')
    expect(kgm.text).toContain('Kategorinin referans birimi her zaman etkindir.')
    const version = /name="version" value="(\d+)"/.exec(kgm.text)![1]!
    const renamed = await client.post('/base/uoms/KGM', {
      version,
      name: 'Kilogram (kg)',
      symbol: 'kg',
      rounding: '3',
      isActive: 'true',
    })
    expect(renamed.status).toBe(303)
    expect((await client.get('/base/uoms/KGM')).text).toContain('Kilogram (kg)')
    await client.get('/base/uoms/new')
    const sack = await client.post('/base/uoms', {
      code: 'CU',
      categoryCode: 'weight',
      name: 'Çuval (50 kg)',
      symbol: 'çuval',
      factorNumerator: '50',
      factorDenominator: '1',
      rounding: '0',
    })
    expect(sack.status).toBe(303)
    expect((await client.get('/base/uoms')).text).toContain('1 CU = 50 KGM')
  })

  it('okuma yetkisi olan kullanıcı listeleri görür ama kayıt ekleyemez', async () => {
    const client = harness.client()
    expect((await client.login('okur@acme.test', 'Okuyucu-Parola-26')).status).toBe(303)
    expect((await client.get('/base/banks')).status).toBe(200)
    const banks = await client.get('/base/banks')
    expect(banks.text).not.toContain('Yeni banka')
    expect((await client.get('/base/banks/new', { accept: 'application/json' })).status).toBe(403)
    expect(
      (await client.post('/base/banks', { eftCode: '0998', name: 'X' }, { accept: 'application/json' })).status
    ).toBe(403)
  })
})
