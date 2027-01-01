/** Stok ve sabit kıymet hareketlerinden muhasebe fişi (Modül Kitapçığı 17, iş kuralları 4–7; ADR-0034). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
const YEAR = Number(TODAY.slice(0, 4))
/** Sabit kıymet kaydı ocak ve şubata tarihlenir; yıl başında da geçmişte kalsın diye önceki yıldır */
const ASSET_YEAR = YEAR - 1

interface Doc {
  id: string
  version: number
}
interface Entry extends Doc {
  date: string
  description: string
  lines: Array<{ accountCode: string; debit: string; credit: string; costCenterCode: string }>
}
interface PostingEvent extends Doc {
  status: string
  error: string
}

describe('Genel muhasebe · stok ve sabit kıymetten fiş', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let warehouseId: string
  let taxGroupId: string
  let customer: string
  let next = 0

  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(`${name}.v1`, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const settle = async () => {
    for (let i = 0; i < 3; i++) expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })
  }
  const entries = (module: string, type: string, id: string) => q<Entry[]>('accounting.get-entries-by-source', { module, type, id })
  const events = (module: string, type: string, id: string) => q<PostingEvent[]>('accounting.list-posting-events', { source: { module, type, id } })
  /** "153 A 50.00": hesap, borç (B) ya da alacak (A), tutar */
  const lines = (e: Entry) => e.lines.map((l) => `${l.accountCode} ${Number(l.debit) ? `B ${l.debit}` : `A ${l.credit}`}`).sort()
  const only = async (module: string, type: string, id: string) => {
    await settle()
    const found = await entries(module, type, id)
    expect(found).toHaveLength(1)
    return lines(found[0]!)
  }
  const product = async (categoryId?: string) => {
    const p = await cmd<Doc & { variants: Array<{ id: string }> }>('product.create-product', { name: `Ürün ${++next}`, type: 'stockable', uomCode: 'C62', taxGroupId, ...(categoryId ? { categoryId } : {}) })
    await cmd('product.change-lifecycle', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const transfer = async (type: string, variantId: string, qty: string, over: Record<string, unknown> = {}, line: Record<string, unknown> = {}) => {
    const t = await cmd<Doc>('stock.create-transfer', { type, warehouseId, scheduledDate: TODAY, ...over, lines: [{ variantId, qty, ...line }] })
    await cmd('stock.confirm-transfer', { id: t.id })
    await cmd('stock.validate-transfer', { id: t.id, date: TODAY })
    return t.id
  }
  const receive = (variantId: string, qty: string, unitCost: string) => transfer('receipt', variantId, qty, {}, { unitCost })
  const work = (no: string) => ({ type: 'manufacturing.work-order', id: `is-${no}`, no })
  const byNo = async (type: string) => (await q<Array<Doc & { type: string }>>('stock.list-transfers', { types: [type] }))[0]!.id
  const month = async (n: number, year = YEAR) =>
    (await q<Array<{ year: number; periods: Array<Doc & { month: number }> }>>('accounting.list-fiscal-years')).find((y) => y.year === year)!.periods.find((p) => p.month === n)!

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'stock', 'assets', 'accounting'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    warehouseId = (await cmd('stock.create-warehouse', { code: 'MRK', name: 'Merkez' })).id
    const vat = (await q<Array<{ id: string; type: string; isActive: boolean; scope: string }>>('base.list-taxes')).find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase')!
    taxGroupId = (await cmd('product.create-tax-group', { code: 'KDV', name: 'KDV', saleTaxIds: [vat.id], purchaseTaxIds: [vat.id] })).id
    customer = await withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner', { kind: 'company', name: 'Nordwind GmbH', countryCode: 'DE', foreignTaxId: 'DE100000001', roles: ['customer'] })).id)
    for (const year of [ASSET_YEAR, YEAR]) await cmd('accounting.open-fiscal-year', { year, costSet: '7A' })
    await cmd('accounting.create-cost-center', { code: 'URT', name: 'Üretim', type: 'production' })
    await cmd('assets.load-default-classes', {})
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('mal kabulünü fatura yazar; sevk satılan malın maliyetini, müşteri iadesi tersini yazar', async () => {
    const v = await product()
    const receipt = await receive(v, '10', '12.5')
    const delivery = await transfer('delivery', v, '4')
    expect(await only('stock', 'stock_transfer', delivery)).toEqual(['153 A 50.00', '621 B 50.00'])
    expect(await events('stock', 'stock_transfer', receipt)).toMatchObject([{ status: 'skipped', error: expect.stringContaining('fatura') }])
    const back = await cmd('stock.return-transfer', { id: delivery })
    await cmd('stock.confirm-transfer', { id: back.id })
    await cmd('stock.validate-transfer', { id: back.id })
    expect(await only('stock', 'stock_transfer', back.id)).toEqual(['153 B 50.00', '621 A 50.00'])
    const page = await web.get(`/stock/transfers/${delivery}`)
    expect(page.text).toContain('data-panel="accounting.stock-transfer-entries"')
    expect(page.text).toContain('Satılan Ticari Mallar Maliyeti')
  })

  it('ürün kategorisine bağlı kural stok ve maliyet hesabını birlikte değiştirir', async () => {
    const category = (await cmd('product.create-category', { code: 'MAMUL', name: 'Mamul' })).id
    await cmd('accounting.create-mapping-rule', { accountRole: 'purchase_goods', accountCode: '152', productCategoryId: category })
    await cmd('accounting.create-mapping-rule', { accountRole: 'stock_cogs', accountCode: '620', productCategoryId: category })
    const v = await product(category)
    await receive(v, '5', '20')
    expect(await only('stock', 'stock_transfer', await transfer('delivery', v, '2'))).toEqual(['152 A 40.00', '620 B 40.00'])
  })

  it('sayım fazlası 397, noksanı 197, hurda 659 hesabına gider', async () => {
    const [a, b] = [await product(), await product()]
    await receive(a, '10', '10')
    await receive(b, '10', '5')
    const locationId = (await q<Array<{ id: string; path: string }>>('stock.list-locations')).find((l) => l.path.startsWith('MRK'))!.id
    const count = await cmd<Doc>('stock.create-count', { warehouseId, locationId, type: 'product', variantIds: [a, b], countDate: TODAY, freeze: true })
    const started = await cmd<{ lines: Array<{ id: string; variantId: string }> }>('stock.start-count', { id: count.id })
    await cmd('stock.save-count-entries', { id: count.id, entries: started.lines.map((l) => ({ lineId: l.id, qtyCounted: l.variantId === a ? '13' : '8' })) })
    await cmd('stock.review-count', { id: count.id })
    await cmd('stock.validate-count', { id: count.id })
    expect(await only('stock', 'stock_count', count.id)).toEqual(['153 A 10.00', '153 B 30.00', '197 B 10.00', '397 A 30.00'])
    expect((await web.get(`/stock/counts/${count.id}`)).text).toContain('data-panel="accounting.stock-count-entries"')

    const move = { source: { type: 'quality.inspection', id: 'm-1', no: 'MUA-1' }, warehouseId, date: TODAY, lines: [{ variantId: b, qty: '2' }] }
    await cmd('stock.move-to-quarantine', move)
    await cmd('stock.scrap-from-quarantine', move)
    await settle()
    const scrap = (await q<Array<{ id: string; reason: string }>>('stock.list-moves', { variantId: b })).find((m) => m.reason.includes('hurda'))!
    expect(await only('stock', 'stock_move', scrap.id)).toEqual(['153 A 10.00', '659 B 10.00'])
  })

  it('üretimde malzeme 710 ve 711 üzerinden 151 hesabına geçer; mamul girişi ve sonradan düzeltilen maliyeti 151 hesabını kapatır', async () => {
    const [part, made] = [await product(), await product()]
    await receive(part, '10', '30')
    await cmd('stock.consume-materials', { source: work('1'), warehouseId, date: TODAY, lines: [{ sourceLineId: 's-1', variantId: part, qty: '4' }] })
    expect(await only('stock', 'stock_transfer', await byNo('production_out'))).toEqual(['151 B 120.00', '153 A 120.00', '710 B 120.00', '711 A 120.00'])
    await cmd('stock.receive-production', { source: work('1'), warehouseId, date: TODAY, sourceLineId: 'is-1', variantId: made, qty: '2', unitCost: '50' })
    const receipt = await byNo('production_in')
    expect(await only('stock', 'stock_transfer', receipt)).toEqual(['151 A 100.00', '153 B 100.00'])
    // Malın yarısı satıldıktan sonra gerçekleşen maliyet 60 çıkar: fark stokta kalana ve satılana bölünür.
    await transfer('delivery', made, '1')
    await cmd('stock.adjust-receipt-cost', { source: work('1'), sourceLineId: 'is-1', unitCost: '60' })
    await settle()
    const all = await entries('stock', 'stock_transfer', receipt)
    expect(all).toHaveLength(2)
    expect(lines(all.find((e) => e.description.includes('düzeltme'))!)).toEqual(['151 A 20.00', '153 B 10.00', '621 B 10.00'])
  })

  it('bakımda kullanılan parça gider yazılır, yarı mamule girmez; geri konan parça gideri azaltır', async () => {
    const part = await product()
    await receive(part, '10', '30')
    const source = { type: 'maintenance.work-order', id: 'b-1', no: 'BE-1' }
    const of = async (type: string) => (await q<Array<Doc & { source: { id: string } | null; type: string }>>('stock.list-transfers-by-source', { type: source.type, id: source.id })).find((t) => t.type === type)!.id
    await cmd('stock.consume-materials', { source, warehouseId, date: TODAY, lines: [{ sourceLineId: 'p-1', variantId: part, qty: '4' }] })
    expect(await only('stock', 'stock_transfer', await of('production_out'))).toEqual(['153 A 120.00', '770 B 120.00'])
    await cmd('stock.receive-production', { source, warehouseId, date: TODAY, sourceLineId: 'p-1', variantId: part, qty: '1', unitCost: '30' })
    expect(await only('stock', 'stock_transfer', await of('production_in'))).toEqual(['153 B 30.00', '770 A 30.00'])
  })

  it('satın alma fiyat farkının satılmış mala düşen payı maliyete yazılır; eksiye çıkılan malın farkı da', async () => {
    const v = await product()
    const source = { type: 'purchase.order', id: 'sip-1', no: 'SIP-1' }
    const receipt = await transfer('receipt', v, '10', { source }, { unitCost: '10', sourceLineId: 'sl-1' })
    await transfer('delivery', v, '4')
    await cmd('stock.adjust-receipt-cost', { source, sourceLineId: 'sl-1', unitCost: '11' })
    // Faturada stok 110'dur; 621: 40 + 4, kalan stok 66.
    expect(await only('stock', 'stock_transfer', receipt)).toEqual(['153 A 4.00', '621 B 4.00'])

    const settings = await q<Record<string, unknown>>('stock.get-settings')
    await cmd('stock.update-settings', { ...settings, negativeStock: true })
    const w = await product()
    await receive(w, '1', '10')
    await transfer('delivery', w, '3')
    const late = await receive(w, '5', '13')
    // Eksideki 2 adet 10 TL'den çıkmıştı; 13 TL'ye girince satış maliyeti 6 TL artar.
    expect(await only('stock', 'stock_transfer', late)).toEqual(['153 A 6.00', '621 B 6.00'])
    await cmd('stock.update-settings', { ...(await q<Record<string, unknown>>('stock.get-settings')), negativeStock: false })
  })

  it('amortisman masraf merkezinin türüne göre gidere, birikmiş amortisman 257 ya da 268 hesabına yazılır', async () => {
    const classes = await q<Array<{ id: string; code: string; accountRoleSet: string }>>('assets.list-classes')
    const classOf = (code: string) => classes.find((c) => c.code === code)!.id
    expect(classes.find((c) => c.code === 'YAZILIM')!.accountRoleSet).toBe('rights')
    await expect(cmd('assets.create-asset-class', { code: 'X', name: 'X', defaultLifeMonths: 12, defaultMethod: 'straight', isIntangible: true, accountRoleSet: 'machinery' })).rejects.toThrow()
    const start = `${ASSET_YEAR}-01-05`
    const commission = async (code: string, className: string, over: Record<string, unknown> = {}) => {
      const a = await cmd('assets.create-asset', { code, name: `Kıymet ${code}`, classId: classOf(className), acquisitionDate: start, inServiceDate: start, acquisitionCost: '120000', ...over })
      return (await cmd('assets.commission-asset', { id: a.id, version: a.version })).id
    }
    const machine = await commission('M1', 'MAKINE', { costCenter: 'URT' })
    const desk = await commission('D1', 'MOBILYA')
    await commission('Y1', 'YAZILIM', { acquisitionCost: '36000' })
    const run = await cmd('assets.create-depreciation-run', { period: `${ASSET_YEAR}-01` })
    await cmd('assets.post-depreciation-run', { id: run.id, version: run.version })
    expect(await only('assets', 'depreciation', run.id)).toEqual(['257 A 3000.00', '268 A 1000.00', '730 B 1000.00', '770 B 3000.00'])
    const [entry] = await entries('assets', 'depreciation', run.id)
    expect(entry!.date).toBe(`${ASSET_YEAR}-01-31`)
    expect(entry!.lines.find((l) => l.accountCode === '730')!.costCenterCode).toBe('URT')
    expect((await web.get(`/assets/depreciation-runs/${run.id}`)).text).toContain('data-panel="accounting.depreciation-entries"')

    // İki ay amortismandan sonra net değer 118.000; 125.000'e satışta kâr 7.000. Faturanın 679 alacağı kapanır.
    const dispose = async (input: Record<string, unknown>) => {
      const d = await cmd('assets.create-disposal', { disposedOn: `${ASSET_YEAR}-02-15`, ...input })
      await cmd('assets.complete-disposal', { id: d.id, version: d.version })
      return d.id
    }
    const sold = await dispose({ assetId: machine, kind: 'sale', saleAmount: '125000', buyerId: customer })
    expect(await only('assets', 'disposal', sold)).toEqual(['253 A 120000.00', '257 B 2000.00', '679 A 7000.00', '679 B 125000.00'])
    expect(await only('assets', 'depreciation', sold)).toEqual(['257 A 1000.00', '730 B 1000.00'])
    const page = (await web.get(`/assets/disposals/${sold}`)).text
    expect(page).toContain('data-panel="accounting.disposal-entries"')
    const scrapped = await dispose({ assetId: desk, kind: 'scrap' })
    expect(await only('assets', 'disposal', scrapped)).toEqual(['255 A 120000.00', '257 B 4000.00', '689 B 116000.00'])
  })

  it('kilitli dönemde stok hareketi ve amortisman kesinleşmez', async () => {
    const v = await product()
    const run = await cmd('assets.create-depreciation-run', { period: `${ASSET_YEAR}-02` })
    const lock = async (n: number, year = YEAR) => cmd('accounting.lock-period', { id: (await month(n, year)).id, version: (await month(n, year)).version, mode: 'full' })
    const open = async (n: number, year = YEAR) => cmd('accounting.reopen-period', { id: (await month(n, year)).id, version: (await month(n, year)).version, reason: 'Düzeltme' })
    const now = Number(TODAY.slice(5, 7))
    await lock(2, ASSET_YEAR)
    await expect(cmd('assets.post-depreciation-run', { id: run.id, version: run.version })).rejects.toThrow(/kilitli/)
    await open(2, ASSET_YEAR)
    await lock(now)
    await expect(receive(v, '1', '1')).rejects.toThrow(/kilitli/)
    await open(now)
    await receive(v, '1', '1')
  })
})
