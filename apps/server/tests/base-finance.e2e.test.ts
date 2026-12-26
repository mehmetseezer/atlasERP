/**
 * Base finansal ana veri: para birimleri, TCMB kurları (yerel sahte TCMB sunucusuyla), kur
 * çevrimi, tarihli vergiler ve oran değişikliği, ödeme koşulları ve vade hesabı, teslim koşulları.
 */
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

interface Rate {
  currencyCode: string
  date: string
  type: string
  rate: string
  source: string
}
interface Tax {
  id: string
  name: string
  type: string
  rateText: string
  validFrom: string
  validTo: string
  replacedById: string
  version: number
}
interface Term {
  id: string
  name: string
  summary: string
  version: number
}

const BULLETIN = readFileSync(new URL('./fixtures/tcmb/17122026.xml', import.meta.url), 'utf8')
// 16.12.2026 bülteni: aynı dosya, farklı tarih ve USD kuru.
const PREVIOUS = BULLETIN.replace('Tarih="17.12.2026"', 'Tarih="16.12.2026"').replace(
  '<ForexBuying>51.2131</ForexBuying>',
  '<ForexBuying>51.0000</ForexBuying>'
)

describe('Base finansal ana veri', () => {
  let tcmb: Server
  let requests: string[]
  let harness: HttpHarness
  let companyId: string
  let plainUserId: string

  beforeAll(async () => {
    requests = []
    tcmb = createServer((req, res) => {
      requests.push(req.url ?? '')
      const body =
        req.url === '/kurlar/today.xml' || req.url === '/kurlar/202612/17122026.xml'
          ? BULLETIN
          : req.url === '/kurlar/202612/16122026.xml'
            ? PREVIOUS
            : undefined
      res.writeHead(body ? 200 : 404, { 'content-type': 'application/xml' }).end(body ?? 'yok')
    })
    await new Promise<void>((resolve) => tcmb.listen(0, '127.0.0.1', resolve))
    const port = (tcmb.address() as AddressInfo).port
    harness = await startHttpApp({
      installModules: ['base'],
      env: { ATLAS_TCMB_BASE_URL: `http://127.0.0.1:${port}/kurlar` },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: 'admin@acme.test', password: 'Yonetici-Parola-1' },
    })
    companyId = setup.companyId
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Finans okuyucu', permissions: ['base.currency.read', 'base.tax.read', 'base.master-data.read'] },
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
    await new Promise<void>((resolve) => tcmb?.close(() => resolve()))
  })

  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(name, input, companyId)
  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)

  async function waitForRates(date: string): Promise<Rate[]> {
    for (let i = 0; i < 100; i++) {
      const rates = await q<Rate[]>('base.list-currency-rates.v1', { date })
      if (rates.some((r) => r.date === date)) return rates
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error(`${date} kurları gelmedi`)
  }

  it('para birimleri, GİB vergi kodları ve teslim koşulları hazır gelir', async () => {
    const active = await q<Array<{ code: string; name: string; minorUnits: number }>>('base.list-currencies.v1')
    expect(active[0]).toMatchObject({ code: 'TRY', name: 'Türk lirası', minorUnits: 2 })
    expect(active.map((c) => c.code)).toEqual(expect.arrayContaining(['USD', 'EUR', 'GBP', 'JPY', 'XDR']))
    expect(active).toHaveLength(23)
    expect(await q<unknown[]>('base.list-currencies.v1', { includeInactive: true })).toHaveLength(167)
    expect(active.find((c) => c.code === 'KWD')?.minorUnits).toBe(3)

    const codes = await q<Array<{ code: string; name: string }>>('base.list-tax-codes.v1')
    expect(codes).toHaveLength(711)
    expect(codes.find((c) => c.code === '0015')?.name).toBe('GERÇEK USULDE KATMA DEĞER VERGİSİ')

    const exemptions = await q<Array<{ code: string; name: string; type: string }>>('base.list-tax-exemptions.v1')
    expect(exemptions).toHaveLength(112)
    const byType = (type: string) => exemptions.filter((e) => e.type === type).length
    expect([
      byType('vat_partial'),
      byType('vat_full'),
      byType('excise'),
      byType('special_base'),
      byType('export_registered'),
    ]).toEqual([39, 46, 9, 12, 4])
    expect(exemptions.find((e) => e.code === '301')).toMatchObject({ name: '11/1-a Mal İhracatı', type: 'vat_full' })
    expect(exemptions.find((e) => e.code === '809')?.name).toBe(
      'Belediyeler Tarafından Yapılan Şehir İçi Yolcu Taşımacılığında Kullanılan Biletlerin ve Kartların Bayiler Tarafından Satışı'
    )
    const withholding = await q<Array<{ code: string; rate: { numerator: number; denominator: number } }>>(
      'base.list-withholding-types.v1'
    )
    expect(withholding).toHaveLength(52)
    expect(withholding.find((w) => w.code === '601')).toMatchObject({ rate: { numerator: 4, denominator: 10 } })
    expect(withholding.find((w) => w.code === '624')).toMatchObject({ rate: { numerator: 2, denominator: 10 } })
    expect(withholding.filter((w) => w.rate.numerator === 10)).toHaveLength(25)

    const incoterms = await q<Array<{ code: string; transport: string }>>('base.list-incoterms.v1')
    expect(incoterms.map((i) => i.code)).toEqual([
      'EXW',
      'FCA',
      'CPT',
      'CIP',
      'DAP',
      'DPU',
      'DDP',
      'FAS',
      'FOB',
      'CFR',
      'CIF',
    ])
    expect(incoterms.find((i) => i.code === 'FOB')?.transport).toBe('sea')
  })

  it('şirket kurulurken KDV oranları tarihleriyle ve ödeme koşulları yüklenir', async () => {
    const now = await q<Tax[]>('base.list-taxes.v1', { type: 'vat', date: '2026-12-17' })
    expect(now.map((t) => t.rateText)).toEqual(['%20', '%10', '%1', '%0'])
    const before = await q<Tax[]>('base.list-taxes.v1', { type: 'vat', date: '2023-07-09' })
    expect(before.map((t) => t.rateText).sort()).toEqual(['%0', '%1', '%18', '%8'])
    const vat18 = before.find((t) => t.rateText === '%18')!
    expect(vat18.validTo).toBe('2023-07-09')
    expect(vat18.replacedById).toBe(now.find((t) => t.rateText === '%20')!.id)

    const terms = await q<Term[]>('base.list-payment-terms.v1')
    expect(terms.map((t) => t.summary)).toEqual(['Peşin', '15 gün', '30 gün', '60 gün', '%50 peşin, %50 30 gün'])

    const other = await run<{ id: string }>('base.create-company.v1', {
      code: 'BETA',
      legalName: 'Beta Lojistik Ltd. Şti.',
    })
    expect(await harness.query<Tax[]>('base.list-taxes.v1', {}, other.id)).toHaveLength(11)
    expect(await harness.query<Term[]>('base.list-payment-terms.v1', {}, other.id)).toHaveLength(5)
  })

  it('belge tarihine göre vergi çözülür: eski tarihte %18, yeni tarihte %20 (kabul kriteri 4)', async () => {
    const vat20 = (await q<Tax[]>('base.list-taxes.v1', { type: 'vat', date: '2026-12-17' })).find(
      (t) => t.rateText === '%20'
    )!
    const old = await q<Tax[]>('base.resolve-taxes.v1', { taxIds: [vat20.id], date: '2023-07-09', direction: 'sale' })
    expect(old.map((t) => t.rateText)).toEqual(['%18'])
    const fresh = await q<Tax[]>('base.resolve-taxes.v1', {
      taxIds: [old[0]!.id],
      date: '2023-07-10',
      direction: 'purchase',
    })
    expect(fresh.map((t) => t.rateText)).toEqual(['%20'])
    await expect(
      q('base.resolve-taxes.v1', { taxIds: [vat20.id], date: '2000-01-01', direction: 'sale' })
    ).rejects.toThrow(/geçerli oran yok/)
  })

  it('TCMB kurları arka plan işiyle alınır; 100 birimlik kur 1 birime indirgenir', async () => {
    await run('base.request-currency-rate-import.v1', { date: '2026-12-17' })
    const rates = await waitForRates('2026-12-17')
    const usd = rates.filter((r) => r.currencyCode === 'USD')
    expect(usd.map((r) => [r.type, r.rate, r.source])).toEqual([
      ['buying', '51.213100', 'tcmb'],
      ['selling', '51.305300', 'tcmb'],
      ['effective_buying', '51.177200', 'tcmb'],
      ['effective_selling', '51.382300', 'tcmb'],
    ])
    expect(rates.find((r) => r.currencyCode === 'JPY' && r.type === 'buying')?.rate).toBe('0.315291')
    // XDR için TCMB yalnızca döviz alış kuru yayımlar.
    expect(rates.filter((r) => r.currencyCode === 'XDR').map((r) => r.type)).toEqual(['buying'])
    expect(requests).toContain('/kurlar/202612/17122026.xml')

    // Aynı gün yeniden alınırsa kayıt çoğalmaz.
    const again = await run<{ written: number }>('base.import-currency-rates.v1', {
      date: '2026-12-17',
      rates: [{ currencyCode: 'USD', unit: 1, forexBuying: '51.2131' }],
    })
    expect(again.written).toBe(0)
  })

  it('hafta sonu ve tatilde son iş gününün kuru kullanılır; elle girilen kur önceliklidir', async () => {
    await run('base.request-currency-rate-import.v1', { date: '2026-12-16' })
    await waitForRates('2026-12-16')
    const rate = (date: string) => q<Rate>('base.get-currency-rate.v1', { currencyCode: 'USD', date, type: 'buying' })
    expect(await rate('2026-12-16')).toMatchObject({ date: '2026-12-16', rate: '51.000000' })
    // 19 Aralık 2026 cumartesi: 17 Aralık bülteni geçerli.
    expect(await rate('2026-12-19')).toMatchObject({ date: '2026-12-17', rate: '51.213100', source: 'tcmb' })
    await expect(rate('2026-12-01')).rejects.toThrow(/kuru yok/)
    // Bülten olmayan gün (404) hata değildir; iş sessizce biter.
    await run('base.request-currency-rate-import.v1', { date: '2026-12-19' })

    await run('base.set-currency-rate.v1', { currencyCode: 'USD', date: '2026-12-17', type: 'buying', rate: '52,5' })
    expect(await rate('2026-12-18')).toMatchObject({ rate: '52.500000', source: 'manual' })
    // TCMB kuru yeniden alınsa da elle girilen kurun üzerine yazılmaz.
    await run('base.import-currency-rates.v1', {
      date: '2026-12-17',
      rates: [{ currencyCode: 'USD', unit: 1, forexBuying: '51.2131' }],
    })
    expect(await rate('2026-12-18')).toMatchObject({ rate: '52.500000', source: 'manual' })
    await run('base.delete-manual-currency-rate.v1', { currencyCode: 'USD', date: '2026-12-17', type: 'buying' })
    expect(await rate('2026-12-18')).toMatchObject({ rate: '51.213100', source: 'tcmb' })
    await expect(
      run('base.set-currency-rate.v1', { currencyCode: 'TRY', date: '2026-12-17', type: 'buying', rate: '1' })
    ).rejects.toThrow(/Türk lirası/)
  })

  it('para biriminin son bültenleri yeniden eskiye listelenir', async () => {
    await waitForRates('2026-12-17')
    const history = await q<Array<{ date: string; type: string; rate: string }>>('base.list-currency-rate-history.v1', {
      currencyCode: 'USD',
      limit: 5,
    })
    expect(history.length).toBeGreaterThan(0)
    expect(history.every((r) => r.type === 'buying')).toBe(true)
    expect(history.map((r) => r.date)).toEqual([...history.map((r) => r.date)].sort().reverse())
    await expect(q('base.list-currency-rate-history.v1', { currencyCode: 'USD', limit: 500 })).rejects.toThrow(
      /Geçersiz girdi/
    )
  })

  it('para birimleri arasında kesin çevrim yapar', async () => {
    const convert = (amount: string, from: string, to: string) =>
      q<{ amount: string }>('base.convert-money.v1', { amount, from, to, date: '2026-12-17' })
    expect((await convert('100', 'USD', 'TRY')).amount).toBe('5121.31')
    // 1000 / 51,2131 = 19,5262… → 19,53
    expect((await convert('1000', 'TRY', 'USD')).amount).toBe('19.53')
    expect((await convert('10000', 'JPY', 'TRY')).amount).toBe('3152.91')
    expect((await convert('3152.91', 'TRY', 'JPY')).amount).toBe('10000')
    expect((await convert('12.345', 'TRY', 'TRY')).amount).toBe('12.35')
    // Çapraz kur TL üzerinden: 100 USD × 51,2131 ÷ EUR alış
    const eur = await q<Rate>('base.get-currency-rate.v1', { currencyCode: 'EUR', date: '2026-12-17' })
    const cross = await convert('100', 'USD', 'EUR')
    expect(Number(cross.amount)).toBeCloseTo((100 * 51.2131) / Number(eur.rate), 2)
    await expect(convert('1', 'USD', 'ABC')).rejects.toThrow(/Para birimi bulunamadı/)
  })

  it('vergi oranı değiştirilemez; oran değişikliği yeni tarihli kayıt açar', async () => {
    const [vat20] = await q<Tax[]>('base.list-taxes.v1', { type: 'vat', date: '2026-12-17' })
    const next = await run<Tax>('base.change-tax-rate.v1', {
      id: vat20!.id,
      version: vat20!.version,
      rateNumerator: 22,
      rateDenominator: 100,
      validFrom: '2027-01-01',
      name: 'KDV %22',
    })
    expect(next).toMatchObject({ name: 'KDV %22', rateText: '%22', validFrom: '2027-01-01', validTo: '' })
    const old = await q<Tax>('base.get-tax.v1', { id: vat20!.id })
    expect(old).toMatchObject({ validTo: '2026-12-31', replacedById: next.id, rateText: '%20' })
    expect((await q<Tax[]>('base.list-taxes.v1', { type: 'vat', date: '2027-01-05' })).map((t) => t.rateText)).toEqual([
      '%22',
      '%10',
      '%1',
      '%0',
    ])
    await expect(
      run('base.change-tax-rate.v1', {
        id: vat20!.id,
        version: old.version,
        rateNumerator: 25,
        rateDenominator: 100,
        validFrom: '2027-02-01',
      })
    ).rejects.toThrow(/zaten değiştirilmiş/)

    // Güncelleme oranı değiştirmez (alan sözleşmede yok).
    const renamed = await run<Tax>('base.update-tax.v1', { id: next.id, version: next.version, name: 'KDV genel oran' })
    expect(renamed.rateText).toBe('%22')

    const otv = await run<Tax>('base.create-tax.v1', {
      type: 'special_consumption',
      name: 'ÖTV %6,7',
      rateNumerator: 67,
      rateDenominator: 1000,
      scope: 'sale',
      gibCode: '0074',
      validFrom: '2026-01-01',
    })
    expect(otv.rateText).toBe('%6,7')
    await expect(
      run('base.create-tax.v1', {
        type: 'special_consumption',
        name: 'ötv %6,7',
        rateNumerator: 1,
        rateDenominator: 100,
        scope: 'sale',
        validFrom: '2026-06-01',
      })
    ).rejects.toThrow(/zaten tanımlı/)
    await expect(
      run('base.create-tax.v1', {
        type: 'vat',
        name: 'Hatalı kod',
        rateNumerator: 1,
        rateDenominator: 100,
        scope: 'sale',
        gibCode: '9999',
        validFrom: '2026-01-01',
      })
    ).rejects.toThrow(/Geçersiz girdi/)
    await expect(
      run('base.create-tax.v1', {
        type: 'withholding_vat',
        name: 'Tevkifat',
        rateNumerator: 5,
        rateDenominator: 10,
        scope: 'purchase',
        validFrom: '2026-01-01',
      })
    ).rejects.toThrow(/Geçersiz girdi/)
    await expect(
      run('base.create-tax.v1', {
        type: 'withholding_vat',
        name: 'Tevkifat 9/10',
        rateNumerator: 9,
        rateDenominator: 10,
        scope: 'purchase',
        withholdingCode: '616',
        validFrom: '2026-01-01',
      })
    ).rejects.toThrow(/Geçersiz girdi/)
    const withholdingTax = await run<{ rateText: string; withholdingCode: string }>('base.create-tax.v1', {
      type: 'withholding_vat',
      name: 'KDV tevkifatı 5/10 (diğer hizmetler)',
      rateNumerator: 5,
      rateDenominator: 10,
      scope: 'purchase',
      withholdingCode: '616',
      validFrom: '2026-01-01',
    })
    expect(withholdingTax).toMatchObject({ rateText: '5/10', withholdingCode: '616' })
    await expect(
      run('base.create-tax.v1', {
        type: 'vat',
        name: 'İhracat %0',
        rateNumerator: 0,
        rateDenominator: 100,
        scope: 'sale',
        exemptionCode: '999',
        validFrom: '2026-01-01',
      })
    ).rejects.toThrow(/Geçersiz girdi/)
    await expect(
      run('base.create-tax.v1', {
        type: 'vat',
        name: 'Fazla',
        rateNumerator: 120,
        rateDenominator: 100,
        scope: 'sale',
        validFrom: '2026-01-01',
      })
    ).rejects.toThrow(/Geçersiz girdi/)
  })

  it('ödeme koşulu satırlıdır; vadeler ve tutarlar kuruşu kuruşuna hesaplanır', async () => {
    const term = await run<Term>('base.create-payment-term.v1', {
      name: '%30 peşin, kalanı 45 gün sonra ayın 15i',
      lines: [
        { percent: '30', days: 0 },
        { percent: '70', days: 45, dayOfMonth: 15 },
      ],
    })
    expect(term.summary).toBe('%30 peşin, %70 45 gün, ayın 15. günü')
    const schedule = await q<Array<{ dueDate: string; amount: string; percent: string }>>(
      'base.compute-payment-schedule.v1',
      { termId: term.id, date: '2026-12-17', amount: '1000.01', currency: 'TRY' }
    )
    // 17.12.2026 + 45 gün = 31.01.2027 → sonraki ayın 15'i
    expect(schedule).toEqual([
      { dueDate: '2026-12-17', amount: '300.00', percent: '30.00' },
      { dueDate: '2027-02-15', amount: '700.01', percent: '70.00' },
    ])
    await expect(
      run('base.create-payment-term.v1', {
        name: 'Eksik',
        lines: [
          { percent: '60', days: 0 },
          { percent: '30', days: 30 },
        ],
      })
    ).rejects.toThrow(/%100/)
    await expect(
      run('base.create-payment-term.v1', { name: '30 GÜN', lines: [{ percent: '100', days: 30 }] })
    ).rejects.toThrow(/zaten var/)
    const updated = await run<Term>('base.update-payment-term.v1', {
      id: term.id,
      version: term.version,
      name: 'Üç taksit',
      lines: [
        { percent: '33,33', days: 30 },
        { percent: '33,33', days: 60 },
        { percent: '33,34', days: 90 },
      ],
    })
    expect(updated.summary).toBe('%33,33 30 gün, %33,33 60 gün, %33,34 90 gün')
  })

  it('tanım yapmak için yetki gerekir; listeler herkese açıktır', async () => {
    await expect(
      harness.dispatch(
        'base.create-tax.v1',
        {
          type: 'vat',
          name: 'Yetkisiz',
          rateNumerator: 5,
          rateDenominator: 100,
          scope: 'sale',
          validFrom: '2026-01-01',
        },
        companyId,
        plainUserId
      )
    ).rejects.toThrow(/yetki|Authorization|izin/i)
    await expect(harness.dispatch('base.request-currency-rate-import.v1', {}, companyId, plainUserId)).rejects.toThrow(
      /yetki|Authorization|izin/i
    )
    expect(await harness.query<unknown[]>('base.list-taxes.v1', {}, companyId, plainUserId)).not.toHaveLength(0)
  })

  it('ekranlar: para birimleri, kurlar, vergiler, ödeme ve teslim koşulları', async () => {
    const client = harness.client()
    expect((await client.login('admin@acme.test', 'Yonetici-Parola-1')).status).toBe(303)
    const home = await client.get('/')
    expect(home.text).toContain('Finansal ana veri')

    const currencies = await client.get('/base/currencies')
    expect(currencies.status).toBe(200)
    expect(currencies.text).toContain('Türk lirası')
    expect(currencies.text).toContain('51.2131')
    expect(currencies.text).not.toContain('@!component')
    const usd = await client.get('/base/currencies/USD')
    expect(usd.text).toContain('ABD doları')
    expect(usd.text).toContain('Döviz alış · son')
    const usdVersion = /name="version" value="(\d+)"/.exec(usd.text)![1]!
    const renamed = await client.post('/base/currencies/USD', {
      version: usdVersion,
      name: 'ABD doları',
      symbol: 'US$',
      isActive: 'true',
    })
    expect(renamed.status).toBe(303)
    expect((await client.get('/base/currencies/USD')).text).toContain('US$')

    const rates = await client.get('/base/currency-rates?date=2026-12-18')
    expect(rates.status).toBe(200)
    expect(rates.text).toContain('Geçerli bülten: 2026-12-17')
    expect(rates.text).not.toContain('@!component')
    const badRate = await client.post('/base/currency-rates/manual', {
      currencyCode: 'EUR',
      date: '2026-12-18',
      type: 'buying',
      rate: 'abc',
    })
    expect(badRate.status).toBe(422)
    const manual = await client.post('/base/currency-rates/manual', {
      currencyCode: 'EUR',
      date: '2026-12-18',
      type: 'buying',
      rate: '60,1234',
    })
    expect(manual.status).toBe(303)
    const afterManual = await client.get(manual.headers.get('location')!)
    expect(afterManual.text).toContain('Elle girilen kur kaydedildi.')
    expect(afterManual.text).toContain('60.1234 *')
    const removed = await client.post('/base/currency-rates/remove', {
      currencyCode: 'EUR',
      date: '2026-12-18',
      type: 'buying',
    })
    expect(removed.status).toBe(303)
    expect((await client.post('/base/currency-rates/import', { date: '2026-12-17' })).status).toBe(303)

    const taxes = await client.get('/base/taxes')
    expect(taxes.status).toBe(200)
    expect(taxes.text).toContain('KDV %18')
    expect(taxes.text).toContain('Geçmiş oran')
    expect(taxes.text).not.toContain('@!component')
    expect((await client.get('/base/taxes?tab=codes')).text).toContain('GERÇEK USULDE KATMA DEĞER VERGİSİ')
    expect((await client.get('/base/taxes?tab=exemptions')).text).toContain('KDV tam istisna')
    const withholdingTab = (await client.get('/base/taxes?tab=withholding')).text
    expect(withholdingTab).toContain('Yük Taşimaciliği Hizmeti')
    expect(withholdingTab).toContain('12000.00')
    const post = (form: Record<string, string>) =>
      client.request('POST', '/base/taxes/withholding-limit', { form: { _csrf: client.csrfToken, ...form } })
    expect((await post({ validFrom: '2027-01-01', amount: '1.500.0' })).status).toBe(422)
    expect((await post({ validFrom: '2027-01-01', amount: '15000,5' })).status).toBe(303)
    const limit = (date: string) => q<{ amount: string } | null>('base.get-withholding-limit.v1', { date })
    expect(await limit('2027-06-01')).toMatchObject({ validFrom: '2027-01-01', amount: '15000.50' })
    expect(await limit('2026-12-31')).toMatchObject({ amount: '12000.00' })
    expect(await limit('2020-01-01')).toBeNull()
    expect((await client.get('/base/taxes/new')).text).toContain('ya da tevkifatta kesir')
    await client.get('/base/taxes/new')
    const badTax = await client.post('/base/taxes', {
      type: 'stamp',
      name: 'Damga',
      rate: 'yüzde',
      scope: 'both',
      validFrom: '2026-01-01',
    })
    expect(badTax.status).toBe(422)
    const stamp = await client.post('/base/taxes', {
      type: 'stamp',
      name: 'Damga vergisi binde 9,48',
      rate: '0,948',
      scope: 'both',
      gibCode: '1047',
      validFrom: '2026-01-01',
    })
    expect(stamp.status).toBe(303)
    const stampPage = await client.get(stamp.headers.get('location')!)
    expect(stampPage.text).toContain('Vergi kaydedildi.')
    expect(stampPage.text).toContain('%0,948')
    const stampVersion = /name="version" value="(\d+)"/.exec(stampPage.text)![1]!
    const stampId = /\/base\/taxes\/([0-9A-Za-z_-]+)/.exec(stamp.headers.get('location')!)![1]!
    const changed = await client.post(`/base/taxes/${stampId}/rate`, {
      version: stampVersion,
      rate: '1',
      validFrom: '2027-01-01',
      name: 'Damga vergisi %1',
    })
    expect(changed.status).toBe(303)
    expect((await client.get(changed.headers.get('location')!)).text).toContain('Yeni oran kaydedildi')

    const terms = await client.get('/base/payment-terms')
    expect(terms.text).toContain('%50 peşin, %50 30 gün')
    expect((await client.get('/base/payment-terms/new')).text).toContain('ilk ayın o gününe')
    const badTerm = await client.post('/base/payment-terms', {
      'name': 'Hatalı',
      'lines[0][percent]': '60',
      'lines[0][days]': '0',
      'lines[1][percent]': '30',
      'lines[1][days]': '30',
    })
    expect(badTerm.status).toBe(422)
    expect(badTerm.text).toContain('%100')
    const term = await client.post('/base/payment-terms', {
      'name': '45 gün',
      'lines[0][percent]': '100',
      'lines[0][days]': '45',
      'lines[1][percent]': '',
      'lines[1][days]': '',
    })
    expect(term.status).toBe(303)
    expect((await client.get(term.headers.get('location')!)).text).toContain('Ödeme koşulu kaydedildi.')

    const incoterms = await client.get('/base/incoterms')
    expect(incoterms.text).toContain('Gemide masrafsız teslim')
  })

  it('okuma yetkisi olan kullanıcı ekranları görür ama değiştiremez', async () => {
    const client = harness.client()
    expect((await client.login('okur@acme.test', 'Okuyucu-Parola-26')).status).toBe(303)
    const rates = await client.get('/base/currency-rates')
    expect(rates.status).toBe(200)
    expect(rates.text).not.toContain('TCMB kurlarını al')
    expect((await client.get('/base/taxes')).text).not.toContain('Yeni vergi')
    expect((await client.get('/base/taxes/new', { accept: 'application/json' })).status).toBe(403)
    expect((await client.post('/base/currency-rates/import', {}, { accept: 'application/json' })).status).toBe(403)
  })
})
