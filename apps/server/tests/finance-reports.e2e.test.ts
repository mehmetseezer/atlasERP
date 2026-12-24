/**
 * Finans raporları (Modül Kitapçığı finance, "Raporlar"): KDV dökümü (hesaplanan, indirilecek,
 * tevkifat), Ba/Bs mutabakat listesi, kasa raporu ve gün sonu sayımı (iş kuralı 13), izinler ve ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness, withInvoiceAddress } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
type Doc = { id: string; version: number; number: string }
interface VatReport {
  output: Array<Record<string, unknown>>
  input: Array<Record<string, unknown>>
  withholding: Array<Record<string, unknown>>
  totals: Record<string, string>
  documents: unknown[]
}
interface CashReport {
  cashboxes: Array<{
    cashboxId: string
    opening: string
    closing: string
    days: Array<{ date: string; closing: string; count: { difference: string; stale: boolean } | null }>
  }>
}

describe('Finans · raporlar', () => {
  let harness: HttpHarness
  let companyId: string
  let vat20: string
  let customer: string
  let supplier: string
  const run = <T>(name: string, input: unknown, as?: string) =>
    harness.dispatch<T>(`finance.${name}.v1`, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) =>
    harness.query<T>(`finance.${name}.v1`, input, companyId, as)
  const november = { from: '2026-11-01', to: '2026-11-30' }

  const sale = async (net: string, date: string, over: Record<string, unknown> = {}, line = {}) => {
    const d = await run<Doc>('create-invoice', {
      partnerId: customer,
      invoiceDate: date,
      lines: [{ description: 'Hizmet', qty: '1', unitPrice: net, taxIds: [vat20], ...line }],
      ...over,
    })
    return run<Doc>('post-invoice', { id: d.id, version: d.version })
  }
  const bill = async (net: string, date: string, no: string, line = {}) => {
    const d = await run<Doc>('create-vendor-bill', {
      partnerId: supplier,
      invoiceDate: date,
      supplierInvoiceNo: no,
      lines: [{ description: 'Danışmanlık', qty: '1', unitPrice: net, taxIds: [vat20], ...line }],
    })
    return run<Doc>('post-vendor-bill', { id: d.id, version: d.version })
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    const base = <T>(name: string) => harness.query<T>(name, {}, companyId)
    vat20 = (
      await base<
        Array<{
          id: string
          type: string
          scope: string
          isActive: boolean
          rate: { numerator: number; denominator: number }
        }>
      >('base.list-taxes.v1')
    ).find(
      (t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator
    )!.id
    const taxOfficeId = (await base<Array<{ id: string }>>('base.list-tax-offices.v1'))[0]!.id
    const partner = async (name: string, taxNumber: string, role: string) => {
      const input = { kind: 'company', name, countryCode: 'TR', taxNumber, taxOfficeId, roles: [role] }
      const p = await harness.dispatch<{ id: string }>('contacts.create-partner.v1', input, companyId)
      return withInvoiceAddress(harness, companyId, p.id)
    }
    customer = await partner('Delta Gıda A.Ş.', '1234567808', 'customer')
    supplier = await partner('Tedarik Metal A.Ş.', '1234578925', 'supplier')
    await sale('1000', '2026-10-31')
    await sale('20000', '2026-11-05', {}, { withholdingCode: '612' })
    await sale('1000', '2026-11-30')
    await bill('30000', '2026-11-10', 'TM-1', { withholdingCode: '612' })
    await bill('500', '2026-11-11', 'TM-2')
    const cancelled = await sale('7000', '2026-11-12')
    await run('cancel-invoice', { id: cancelled.id, version: cancelled.version, reason: 'Yanlış cari' })
    // Taslak sayılmaz
    await run('create-invoice', {
      partnerId: customer,
      invoiceDate: '2026-11-15',
      lines: [{ description: 'Taslak', qty: '1', unitPrice: '9999', taxIds: [vat20] }],
    })
  }, 120_000)
  afterAll(async () => {
    await harness?.close()
  })

  it('KDV dökümü: satışta tevkif edilmeyen, alışta tamamı; alış tevkifatı 2 No.lu beyana ayrılır', async () => {
    const r = await q<VatReport>('get-vat-report', november)
    // 612 temizlik: 9/10. Satış 20.000 → KDV 4.000, tevkif 3.600; ikinci satış KDV 200.
    expect(r.output).toEqual([
      {
        type: 'sale',
        rate: '1/5',
        exemptionCode: '',
        count: 2,
        base: '21000.00',
        vat: '4200.00',
        withheld: '3600.00',
        declared: '600.00',
      },
    ])
    expect(r.input).toMatchObject([
      { type: 'purchase', count: 2, base: '30500.00', vat: '6100.00', withheld: '5400.00', declared: '6100.00' },
    ])
    expect(r.withholding).toMatchObject([
      { type: 'purchase', code: '612', withheld: '5400.00' },
      { type: 'sale', code: '612', withheld: '3600.00' },
    ])
    expect(r.totals).toEqual({
      output: '600.00',
      input: '6100.00',
      difference: '-5500.00',
      reverseCharge: '5400.00',
    })
    await expect(q('get-vat-report', { from: '2026-11-30', to: '2026-11-01' })).rejects.toThrow()
  })

  it('Ba/Bs listesi: KDV hariç toplam, belge sayısı, VKN ve en az tutar', async () => {
    const bs = await q<{ threshold: string; rows: unknown[] }>('get-partner-turnover', { side: 'bs', ...november })
    expect(bs.threshold).toBe('5000.00')
    expect(bs.rows).toMatchObject([
      { partnerName: 'Delta Gıda A.Ş.', taxNumber: '1234567808', count: 2, total: '21000.00' },
    ])
    const ba = async (threshold: string) =>
      (await q<{ rows: unknown[] }>('get-partner-turnover', { side: 'ba', ...november, threshold })).rows
    expect(await ba('30500')).toMatchObject([{ partnerName: 'Tedarik Metal A.Ş.', count: 2, total: '30500.00' }])
    expect(await ba('30500.01')).toEqual([])
  })

  it('kasa raporu günleri devreder; gün sonu farkı açıklama ister, sonradan eklenen hareket işaretlenir', async () => {
    const box = await run<{ id: string }>('create-cashbox', { code: 'KASA-1', name: 'Merkez kasa' })
    const entry = async (type: 'in' | 'out', amount: string, date: string) => {
      const e = await run<Doc>('create-cash-entry', { type, amount, date, cashboxId: box.id })
      await run('post-cash-entry', { id: e.id, version: e.version })
    }
    await entry('in', '100', '2026-10-20')
    await entry('in', '50', '2026-11-02')
    await entry('out', '30', '2026-11-02')
    await entry('out', '20', '2026-11-04')
    const report = async () => (await q<CashReport>('get-cash-report', november)).cashboxes[0]!
    expect(await report()).toMatchObject({
      opening: '100.00',
      closing: '100.00',
      days: [
        { date: '2026-11-02', closing: '120.00', count: null },
        { date: '2026-11-04', closing: '100.00', count: null },
      ],
    })
    const close = (counted: string, over = {}) =>
      run<{ difference: string }>('close-cash-day', { cashboxId: box.id, date: '2026-11-02', counted, ...over })
    await expect(close('115')).rejects.toThrow()
    expect(await close('115', { note: 'Eksik para üstü' })).toMatchObject({ expected: '120.00', difference: '-5.00' })
    await expect(close('115', { date: '2099-01-01', note: 'x' })).rejects.toThrow()
    expect((await report()).days[0]!.count).toMatchObject({ difference: '-5.00', stale: false })
    await entry('out', '5', '2026-11-02')
    expect((await report()).days[0]!.count).toMatchObject({ stale: true })
    // Yeniden sayım aynı günün kaydını günceller.
    expect(await close('115')).toMatchObject({ difference: '0.00' })
    expect((await report()).days[0]!.count).toMatchObject({ difference: '0.00', stale: false })
  })

  it('izinler ve ekranlar', async () => {
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Kasiyer', permissions: ['finance.workspace.read', 'finance.cash.read'] },
      companyId
    )
    const user = await harness.dispatch<{ id: string }>(
      'base.create-user.v1',
      { name: 'Kasiyer', email: 'kasa@acme.test', password: 'Kasiyer-Parola-1', roleIds: [role.id] },
      companyId
    )
    await expect(q('get-vat-report', november, user.id)).rejects.toThrow()
    await expect(q('get-partner-turnover', { side: 'bs' }, user.id)).rejects.toThrow()
    const boxes = (await q<CashReport>('get-cash-report', november, user.id)).cashboxes
    expect(boxes).toHaveLength(1)
    await expect(
      run('close-cash-day', { cashboxId: boxes[0]!.cashboxId, date: '2026-11-02', counted: '1' }, user.id)
    ).rejects.toThrow()

    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const get = async (path: string) => {
      const r = await client.request('GET', path)
      expect(r.status, path).toBe(200)
      return r.text
    }
    const range = 'from=2026-11-01&to=2026-11-30'
    const vat = await get(`/finance/reports/vat?${range}`)
    expect(vat).toContain('5.400,00')
    expect(vat).toContain('Fark (devreden yönünde)')
    expect(await get(`/finance/reports/vat/export?${range}`)).toContain('Tevkif edilen (TRY)')
    expect(await get(`/finance/reports/turnover?side=bs&${range}`)).toContain('1234567808')
    expect(await get(`/finance/reports/turnover/export?side=bs&${range}`)).toContain('21000.00')
    expect(await get(`/finance/reports/cash?${range}`)).toContain('Gün sonu sayımı')
    expect(await get(`/finance/reports/cash/export?${range}`)).toContain('KASA-1')
    expect(await get('/finance/reports/dispatches')).toContain('Satış modülü kuruluyken')
    expect(await get('/finance/settings')).toContain('Sevkten sonra fatura süresi')
    expect(await get('/finance/workspace')).not.toContain('faturasız sevk')

    const form = {
      _csrf: client.csrfToken,
      from: november.from,
      to: november.to,
      cashboxId: '',
      closeCashboxId: boxes[0]!.cashboxId,
    }
    const wrong = await client.request('POST', '/finance/reports/cash/close', {
      form: { ...form, date: '2026-11-04', counted: '1', note: '' },
    })
    expect(wrong.status).toBe(422)
    expect(wrong.text).toContain('açıklama zorunlu')
    const saved = await client.request('POST', '/finance/reports/cash/close', {
      form: { ...form, date: '2026-11-04', counted: '95', note: '' },
    })
    expect(saved.status).toBe(303)
  })
})
