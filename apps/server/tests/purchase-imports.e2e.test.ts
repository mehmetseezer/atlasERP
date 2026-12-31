/**
 * İthalat dosyası (ADR-0051): navlun ve gümrüğün kabul edilmiş malın stok maliyetine dağıtılması, geri alınması,
 * muhasebe fişi ve fiyat farkıyla birlikte çalışması; ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
interface Order { id: string; number: string; version: number; lines: Array<{ id: string; qtyReceived: string }> }
interface Transfer { id: string; lines: Array<{ id: string }> }
interface File {
  id: string
  number: string
  version: number
  status: string
  problem: string
  inventoryValue: string
  varianceValue: string
  costTotal: string
  lines: Array<{ id: string; qty: string; available: string; share: string; goodsValue: string; landedUnitCost: string }>
  costs: Array<{ id: string; amountLocal: string }>
}

describe('Satın alma · ithalat dosyası', () => {
  let harness: HttpHarness
  let companyId: string
  let supplier: string
  let taxGroupId: string

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(name, input, companyId)
  const file = (name: string, input: unknown) => run<File>(`purchase.${name}.v1`, input)
  const settle = async () => expect((await harness.drainOutbox()).dead).toBe(0)
  const unitCost = async (variantId: string) => (await q<{ unitCost: string }>('stock.get-unit-cost.v1', { variantId })).unitCost
  const product = async (code: string) => {
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { code, name: code, type: 'stockable', uomCode: 'C62', taxGroupId })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const receivedOrder = async (lines: Array<{ variantId: string; qty: string; unitPrice: string }>) => {
    const draft = await run<Order>('purchase.create-order.v1', { supplierId: supplier, orderDate: TODAY, expectedDate: TODAY, lines })
    const o = await run<Order>('purchase.confirm-order.v1', { id: draft.id, version: draft.version })
    const [t] = await q<Transfer[]>('stock.list-transfers-by-source.v1', { type: 'purchase.order', id: o.id })
    await run('stock.validate-transfer.v1', { id: t!.id })
    await settle()
    return q<Order>('purchase.get-order.v1', { id: o.id })
  }
  const consume = async (variantId: string, qty: string) => {
    const out = await run<{ transfer: Transfer }>('stock.create-delivery-order.v1', { source: { type: 'test.order', id: `T-${variantId}`, no: 'T' }, date: TODAY, lines: [{ sourceLineId: 'L', variantId, qty }] })
    await run('stock.validate-transfer.v1', { id: out.transfer.id })
  }
  const opened = async (title: string, order: Order) => file('add-import-order', { id: (await file('create-import-file', { title })).id, orderId: order.id })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'purchase', 'finance', 'accounting'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })
    ).companyId
    await run('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })
    const taxes = await q<Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>>('base.list-taxes.v1')
    const vat = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'sale' && t.rate.numerator * 5 === t.rate.denominator)!
    taxGroupId = (await run<{ id: string }>('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat.id], purchaseTaxIds: [vat.id] })).id
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1'))[0]!.id
    supplier = (await run<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Shanghai Metal', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId, roles: ['supplier'] })).id
  }, 90_000)
  afterAll(async () => {
    await harness?.close()
  })

  it('masraf bedele ve miktara göre dağıtılır; tüketilmiş malın payı maliyet farkıdır, geri alınınca maliyet eski hâline döner', async () => {
    const [a, b] = [await product('ITH-A'), await product('ITH-B')]
    const o = await receivedOrder([{ variantId: a, qty: '100', unitPrice: '30' }, { variantId: b, qty: '100', unitPrice: '10' }])
    await consume(a, '40')
    let f = await opened('Şanghay konteyneri', o)
    expect(f).toMatchObject({ problem: 'Masraf ekleyin.', lines: [{ qty: '100', goodsValue: '3000.00' }, { goodsValue: '1000.00' }] })
    await expect(file('allocate-import-file', { id: f.id, version: f.version })).rejects.toThrow(/Masraf ekleyin/)

    f = await file('add-import-cost', { id: f.id, kind: 'freight', basis: 'weight', currencyCode: 'USD', amount: '10', rate: '40' })
    expect(f.problem).toMatch(/ağırlığını/)
    f = await file('remove-import-cost', { id: f.id, costId: f.costs[0]!.id })
    f = await file('add-import-cost', { id: f.id, kind: 'freight', basis: 'value', currencyCode: 'USD', amount: '10', rate: '40' })
    f = await file('add-import-cost', { id: f.id, kind: 'customs', basis: 'qty', currencyCode: 'TRY', amount: '200', documentNo: 'GB-1' })
    // Navlun 400 → 300 + 100; gümrük 200 → 100 + 100
    expect(f).toMatchObject({ problem: '', costTotal: '600.00', lines: [{ share: '400.00', landedUnitCost: '34.0000' }, { share: '200.00', landedUnitCost: '12.0000' }] })

    f = await file('allocate-import-file', { id: f.id, version: f.version })
    expect(f).toMatchObject({ status: 'allocated', inventoryValue: '440.00', varianceValue: '160.00' })
    expect([await unitCost(a), await unitCost(b)]).toEqual(['34.0000', '12.0000'])
    await expect(file('add-import-cost', { id: f.id, kind: 'other', basis: 'qty', currencyCode: 'TRY', amount: '1' })).rejects.toThrow(/geri alın/)
    await settle()
    const f2 = await file('undo-import-allocation', { id: f.id, version: f.version })
    expect(f2).toMatchObject({ status: 'open', lines: [{ share: '400.00' }, { share: '200.00' }] })
    expect([await unitCost(a), await unitCost(b)]).toEqual(['30.0000', '10.0000'])
    await settle()
  })

  it('miktar başka dosyayla paylaşılır; kabulü aşan miktar ve stoğa girmemiş sipariş reddedilir', async () => {
    const v = await product('ITH-C')
    const o = await receivedOrder([{ variantId: v, qty: '100', unitPrice: '10' }])
    let first = await opened('Birinci parti', o)
    first = await file('update-import-file', { id: first.id, version: first.version, title: 'Birinci parti', lines: [{ id: first.lines[0]!.id, qty: '60', weight: '12,5' }] })
    const second = await opened('İkinci parti', o)
    expect(second.lines[0]).toMatchObject({ qty: '40', available: '40' })
    await expect(file('update-import-file', { id: first.id, version: first.version, title: 'x', lines: [{ id: first.lines[0]!.id, qty: '61' }] })).rejects.toThrow(/Geçersiz girdi/)
    await expect(opened('Üçüncü', o)).rejects.toThrow(/Geçersiz girdi/)
    expect(await q<Array<{ id: string }>>('purchase.list-import-orders.v1')).not.toContainEqual(expect.objectContaining({ id: o.id }))
    // İki dosya da dağıtılır: 60 × 1 + 40 × 2 = 140 masraf, 100 adet
    for (const [f, amount] of [[first, '60'], [second, '80']] as const) {
      const c = await file('add-import-cost', { id: f.id, kind: 'freight', basis: 'qty', currencyCode: 'TRY', amount })
      await file('allocate-import-file', { id: c.id, version: c.version })
    }
    expect(await unitCost(v)).toBe('11.4000')

    const draft = await run<Order>('purchase.create-order.v1', { supplierId: supplier, orderDate: TODAY, expectedDate: TODAY, lines: [{ variantId: v, qty: '5', unitPrice: '10' }] })
    await expect(opened('Gelmemiş', draft)).rejects.toThrow(/Geçersiz girdi/)
  })

  it('sonradan kabul edilen fiyat farkı masraf payını silmez', async () => {
    const v = await product('ITH-D')
    const o = await receivedOrder([{ variantId: v, qty: '100', unitPrice: '10' }])
    let f = await opened('Fiyat farkı', o)
    f = await file('add-import-cost', { id: f.id, kind: 'customs', basis: 'value', currencyCode: 'TRY', amount: '200' })
    await file('allocate-import-file', { id: f.id, version: f.version })
    expect(await unitCost(v)).toBe('12.0000')
    await run('stock.adjust-receipt-cost.v1', { source: { type: 'purchase.order', id: o.id, no: '' }, sourceLineId: o.lines[0]!.id, unitCost: '11' })
    expect(await unitCost(v)).toBe('13.0000')
  })

  it('dağıtımın fişi hazır kurallarla kesilir: masraf 157 hesabından stoka geçer', async () => {
    await run('accounting.open-fiscal-year.v1', { year: Number(TODAY.slice(0, 4)), costSet: '7A' })
    const v = await product('ITH-F')
    const o = await receivedOrder([{ variantId: v, qty: '10', unitPrice: '10' }])
    const f = await file('add-import-cost', { id: (await opened('Muhasebe', o)).id, kind: 'freight', basis: 'value', currencyCode: 'TRY', amount: '50' })
    await file('allocate-import-file', { id: f.id, version: f.version })
    await settle()
    const rules = await q<Array<{ accountRole: string; accountCode: string }>>('accounting.list-mapping-rules.v1')
    expect(rules.filter((r) => r.accountRole === 'stock_landed_cost')).toMatchObject([{ accountCode: '157' }])
    const events = await q<Array<{ eventType: string; status: string; error: string; entryId: string | null }>>('accounting.list-posting-events.v1', {})
    const landed = events.filter((e) => e.eventType.startsWith('stock.') && e.status === 'posted')
    const entries = await Promise.all(landed.map((e) => q<{ lines: Array<{ accountCode: string; debit: string; credit: string }> }>('accounting.get-journal-entry.v1', { id: e.entryId })))
    expect(entries.map((e) => e.lines.map((l) => [l.accountCode, l.debit, l.credit]))).toEqual([[['153', '50.00', '0.00'], ['157', '0.00', '50.00']]])
  })

  it('ekran: dosya açılır, sipariş ve masraf eklenir, hata girilenle görünür, dağıtılır', async () => {
    const v = await product('ITH-E')
    const o = await receivedOrder([{ variantId: v, qty: '10', unitPrice: '10' }])
    const web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    expect((await web.post('/purchase/imports', { title: '' })).status).toBe(422)
    const made = await web.post('/purchase/imports', { title: 'Ekran dosyası', transportNo: 'BL-77' })
    const url = made.headers.get('location')!.split('?')[0]!
    expect((await web.get(url)).text).toContain('Dosyaya sipariş ekleyin')
    expect((await web.post(`${url}/orders`, { orderId: o.id })).status).toBe(303)
    const wrong = await web.post(`${url}/costs`, { kind: 'freight', basis: 'value', currencyCode: 'TRY', amount: 'on', description: 'Deniz navlunu' })
    expect(wrong.status).toBe(422)
    expect(wrong.text).toContain('Deniz navlunu')
    expect((await web.post(`${url}/costs`, { kind: 'freight', basis: 'value', currencyCode: 'TRY', amount: '50,00' })).status).toBe(303)
    const page = await web.get(url)
    expect(page.text).toContain('Maliyete dağıt')
    expect(page.text).not.toContain('@!component')
    expect((await web.post(`${url}/allocate`, {})).status).toBe(303)
    expect(await unitCost(v)).toBe('15.0000')
    expect((await web.get(url)).text).toContain('Dağıtımı geri al')
    expect((await web.get('/purchase/imports')).text).toContain('Ekran dosyası')
    expect((await web.get('/purchase/imports/new')).status).toBe(200)
  })
})
