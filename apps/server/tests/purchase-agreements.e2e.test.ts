/**
 * purchase modülü, altıncı dilim (Modül Kitapçığı 15): çerçeve sözleşme fiyat önceliği (iş kuralı 1),
 * taahhüt aşım uyarısı ve süresi dolan sözleşmeden sipariş çekilememesi (iş kuralı 7), ikmal
 * önerisinin talep veya taslak sipariş olarak açılması ve tekrarında miktar güncellemesi (iş kuralı
 * 10, kabul 5).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Agreement {
  id: string
  number: string
  status: string
  version: number
  lines: Array<{ id: string; variantId: string; qtyOrdered: string; usagePercent: string }>
}
interface Order {
  id: string
  number: string
  status: string
  version: number
  agreementId: string | null
  lines: Array<{ id: string; variantId: string; qtyOrdered: string; unitPrice: string; priceSource: string }>
}
interface Suggestion {
  id: string
  variantId: string
  qty: string
  status: string
  targetType: string
  targetId: string
  timesSuggested: number
}

describe('Satın alma · çerçeve sözleşme ve ikmal önerisi', () => {
  let harness: HttpHarness
  let companyId: string
  let supplier: string
  let other: string
  let taxGroupId: string
  let warehouseId: string
  let seq = 0
  const today = new Date().toISOString().slice(0, 10)
  const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const order = (id: string) => q<Order>('purchase.get-order.v1', { id })
  const event = (name: string, payload: unknown) =>
    harness.deliverEvent(name, payload, companyId, `01EVT${String(++seq).padStart(21, '0')}`)
  const product = async (code: string) => {
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code,
      name: code,
      type: 'stockable',
      uomCode: 'C62',
      taxGroupId,
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const settings = async (patch: Record<string, unknown>) => {
    const s = await q<Record<string, unknown>>('purchase.get-settings.v1', {})
    await run('purchase.update-settings.v1', { ...s, ...patch })
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'purchase'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const taxes = await q<
      Array<{
        id: string
        type: string
        scope: string
        isActive: boolean
        rate: { numerator: number; denominator: number }
      }>
    >('base.list-taxes.v1', {})
    const vat20 = taxes.find(
      (t) => t.type === 'vat' && t.isActive && t.scope !== 'sale' && t.rate.numerator * 5 === t.rate.denominator
    )!
    taxGroupId = (
      await run<{ id: string }>('product.create-tax-group.v1', {
        code: 'KDV20',
        name: 'KDV %20',
        saleTaxIds: [vat20.id],
        purchaseTaxIds: [vat20.id],
      })
    ).id
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    const partner = async (name: string, taxNumber: string) =>
      (
        await run<{ id: string }>('contacts.create-partner.v1', {
          kind: 'company',
          name,
          countryCode: 'TR',
          taxNumber,
          taxOfficeId,
          roles: ['supplier'],
        })
      ).id
    supplier = await partner('Çelik Boru A.Ş.', '1234567808')
    other = await partner('Yedek Tedarik Ltd.', '1234578925')
    warehouseId = (await run<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('etkin sözleşmenin fiyatı önceliklidir; taahhüt aşılınca uyarı, iptalde çekilen geri düşer', async () => {
    const pipe = await product('BORU-01')
    await run('purchase.create-supplier-price.v1', { supplierId: supplier, variantId: pipe, unitPrice: '120' })
    const draft = await run<Agreement>('purchase.create-agreement.v1', {
      supplierId: supplier,
      type: 'quantity',
      validFrom: shift(-10),
      validTo: shift(60),
      lines: [{ variantId: pipe, unitPrice: '100', qtyCommitted: '50' }],
    })
    expect(draft.status).toBe('draft')
    // Taslak sözleşme fiyat vermez: tedarikçi fiyatı gelir.
    const before = await run<Order>('purchase.create-order.v1', {
      supplierId: supplier,
      lines: [{ variantId: pipe, qty: '1' }],
    })
    expect(before.lines[0]!.priceSource).toBe('supplier_price')
    const active = await run<Agreement>('purchase.activate-agreement.v1', { id: draft.id, version: draft.version })
    expect(active.status).toBe('active')
    // Aynı tedarikçinin aynı dönemde ikinci etkin sözleşmesi olamaz.
    const second = await run<Agreement>('purchase.create-agreement.v1', {
      supplierId: supplier,
      type: 'price',
      validFrom: shift(-1),
      validTo: shift(5),
      lines: [{ variantId: pipe, unitPrice: '90' }],
    })
    await expect(run('purchase.activate-agreement.v1', { id: second.id, version: second.version })).rejects.toThrow()

    const resolved = await q<{ unitPrice: string; source: string }>('purchase.get-supplier-price.v1', {
      supplierId: supplier,
      variantId: pipe,
      qty: '1',
      date: today,
    })
    expect(resolved).toMatchObject({ unitPrice: '100', source: 'agreement' })

    const pulled = await run<{ orderId: string; warnings: string[] }>('purchase.create-order-from-agreement.v1', {
      agreementId: draft.id,
      lines: [{ variantId: pipe, qty: '40' }],
    })
    expect(pulled.warnings).toEqual([])
    const o1 = await order(pulled.orderId)
    expect(o1.agreementId).toBe(draft.id)
    expect(o1.lines[0]).toMatchObject({ unitPrice: '100.0000', priceSource: 'agreement' })
    await run('purchase.confirm-order.v1', { id: o1.id, version: o1.version })
    let a = await q<Agreement>('purchase.get-agreement.v1', { id: draft.id })
    expect(a.lines[0]).toMatchObject({ qtyOrdered: '40', usagePercent: '80.0' })

    // İkinci çekiş taahhüdü aşar: çekme anında uyarı, onayda sözleşme notu.
    const over = await run<{ orderId: string; warnings: string[] }>('purchase.create-order-from-agreement.v1', {
      agreementId: draft.id,
      lines: [{ variantId: pipe, qty: '15' }],
    })
    expect(over.warnings.join(' ')).toMatch(/taahhüt 50/)
    const o2 = await order(over.orderId)
    await run('purchase.confirm-order.v1', { id: o2.id, version: o2.version })
    a = await q<Agreement>('purchase.get-agreement.v1', { id: draft.id })
    expect(a.lines[0]).toMatchObject({ qtyOrdered: '55', usagePercent: '110.0' })

    // Onaylı sipariş iptal edilince çekilen miktar geri düşer.
    const confirmed = await order(o2.id)
    await run('purchase.cancel-order.v1', { id: o2.id, version: confirmed.version, reason: 'Vazgeçildi' })
    a = await q<Agreement>('purchase.get-agreement.v1', { id: draft.id })
    expect(a.lines[0]!.qtyOrdered).toBe('40')

    const report = await q<{ agreementUsage: Array<{ number: string; usagePercent: string }> }>(
      'purchase.get-report.v1',
      {}
    )
    expect(report.agreementUsage.find((u) => u.number === a.number)?.usagePercent).toBe('80.0')
  })

  it('süresi dolan sözleşme etkinleştirilemez, fiyatı siparişe gelmez (iş kuralı 7)', async () => {
    const flange = await product('FLANS-01')
    const old = await run<Agreement>('purchase.create-agreement.v1', {
      supplierId: other,
      type: 'price',
      validFrom: shift(-60),
      validTo: shift(-1),
      lines: [{ variantId: flange, unitPrice: '55' }],
    })
    await expect(run('purchase.activate-agreement.v1', { id: old.id, version: old.version })).rejects.toThrow(
      /bitişi geçmiş/
    )
    await expect(
      run('purchase.create-order-from-agreement.v1', { agreementId: old.id, lines: [{ variantId: flange, qty: '1' }] })
    ).rejects.toThrow(/etkin sözleşme/)
    const o = await run<Order>('purchase.create-order.v1', {
      supplierId: other,
      lines: [{ variantId: flange, qty: '1', unitPrice: '60' }],
    })
    expect(o.agreementId).toBeNull()
    expect(o.lines[0]!.priceSource).toBe('manual')
  })

  it('ikmal önerisi taslak talep açar; tekrarında yeni belge açılmaz, miktar güncellenir (kabul 5)', async () => {
    const valve = await product('VANA-80')
    await event('stock.reorder-suggested.v1', {
      variantId: valve,
      warehouseId,
      qty: '20',
      route: 'buy',
      originRef: 'MIN-MAX',
    })
    let list = (await q<Suggestion[]>('purchase.list-reorder-suggestions.v1', { status: 'open' })).filter(
      (s) => s.variantId === valve
    )
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ targetType: 'requisition', qty: '20', timesSuggested: 1 })
    const reqId = list[0]!.targetId

    await event('stock.reorder-suggested.v1', { variantId: valve, warehouseId, qty: '35', route: 'buy' })
    list = (await q<Suggestion[]>('purchase.list-reorder-suggestions.v1', {})).filter((s) => s.variantId === valve)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ targetId: reqId, qty: '35', timesSuggested: 2 })
    const req = await q<{ source: string; status: string; lines: Array<{ qty: string }> }>(
      'purchase.get-requisition.v1',
      { id: reqId }
    )
    expect(req).toMatchObject({ source: 'reorder', status: 'draft' })
    expect(req.lines.map((l) => l.qty)).toEqual(['35'])
    const reqs = await q<Array<{ id: string; source: string }>>('purchase.list-requisitions.v1', {})
    expect(reqs.filter((r) => r.source === 'reorder')).toHaveLength(1)

    // Üretim rotası satın almaya gelmez.
    await event('stock.reorder-suggested.v1', { variantId: valve, warehouseId, qty: '5', route: 'manufacture' })
    expect(
      (await q<Suggestion[]>('purchase.list-reorder-suggestions.v1', {})).filter((s) => s.variantId === valve)
    ).toHaveLength(1)

    // Talep onaya gidince öneri tamamlanır; sonraki öneri yeni belge açar.
    const draft = await q<{ id: string; version: number }>('purchase.get-requisition.v1', { id: reqId })
    await run('purchase.submit-requisition.v1', { id: draft.id, version: draft.version })
    await event('stock.reorder-suggested.v1', { variantId: valve, warehouseId, qty: '12', route: 'buy' })
    list = (await q<Suggestion[]>('purchase.list-reorder-suggestions.v1', {})).filter((s) => s.variantId === valve)
    expect(list.map((s) => s.status).sort()).toEqual(['done', 'open'])
    const fresh = list.find((s) => s.status === 'open')!
    expect(fresh.targetId).not.toBe(reqId)

    await run('purchase.dismiss-reorder-suggestion.v1', { id: fresh.id })
    expect(
      (await q<Suggestion[]>('purchase.list-reorder-suggestions.v1', { status: 'dismissed' })).map((s) => s.id)
    ).toContain(fresh.id)
  })

  it('ayar sipariş ise tercihli tedarikçiye taslak sipariş açılır ve tekrarında satır miktarı güncellenir', async () => {
    await settings({ reorderTarget: 'order' })
    const gasket = await product('CONTA-01')
    await run('purchase.create-supplier-price.v1', {
      supplierId: other,
      variantId: gasket,
      unitPrice: '8',
      isPreferred: true,
    })
    await event('stock.reorder-suggested.v1', { variantId: gasket, warehouseId, qty: '100' })
    let [s] = (await q<Suggestion[]>('purchase.list-reorder-suggestions.v1', {})).filter((x) => x.variantId === gasket)
    expect(s).toMatchObject({ targetType: 'order', status: 'open' })
    let o = await order(s!.targetId)
    expect(o.status).toBe('draft')
    expect(o.lines[0]).toMatchObject({ qtyOrdered: '100', unitPrice: '8.0000' })

    await event('stock.reorder-suggested.v1', { variantId: gasket, warehouseId, qty: '150' })
    ;[s] = (await q<Suggestion[]>('purchase.list-reorder-suggestions.v1', {})).filter((x) => x.variantId === gasket)
    expect(s).toMatchObject({ targetId: o.id, qty: '150', timesSuggested: 2 })
    o = await order(o.id)
    expect(o.lines).toHaveLength(1)
    expect(o.lines[0]!.qtyOrdered).toBe('150')

    // Tedarikçi fiyatı olmayan üründe sipariş açılamaz: talebe düşer.
    const bolt = await product('CIVATA-01')
    await event('stock.reorder-suggested.v1', { variantId: bolt, warehouseId, qty: '500' })
    const [b] = (await q<Suggestion[]>('purchase.list-reorder-suggestions.v1', {})).filter((x) => x.variantId === bolt)
    expect(b!.targetType).toBe('requisition')
    await settings({ reorderTarget: 'requisition' })
  })

  it('ekranlar: sözleşme listesi, kayıt, etkinleştirme, siparişe çekme ve ikmal önerileri', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const elbow = await product('DIRSEK-01')
    const created = await client.request('POST', '/purchase/agreements', {
      form: {
        _csrf: client.csrfToken,
        supplierId: other,
        type: 'price',
        validFrom: shift(-1),
        validTo: shift(20),
        lineCount: '1',
        l0_variantId: elbow,
        l0_unitPrice: '12,5',
      },
    })
    expect(created.status).toBe(303)
    const id = /\/purchase\/agreements\/([^/?]+)/.exec(created.headers.get('location')!)![1]!
    const doc = await q<Agreement>('purchase.get-agreement.v1', { id })
    const activated = await client.request('POST', `/purchase/agreements/${id}/actions/activate`, {
      form: { _csrf: client.csrfToken, version: String(doc.version) },
    })
    expect(activated.status).toBe(303)
    const page = await client.request('GET', `/purchase/agreements/${id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Siparişe çek')
    const lineId = doc.lines[0]!.id
    const pulled = await client.request('POST', `/purchase/agreements/${id}/actions/order`, {
      form: { _csrf: client.csrfToken, [`q_${lineId}`]: '3' },
    })
    expect(pulled.status).toBe(303)
    expect(pulled.headers.get('location')).toMatch(/\/purchase\/orders\//)
    for (const path of [
      '/purchase/agreements',
      '/purchase/agreements/new',
      '/purchase/reorder-suggestions',
      '/purchase/reorder-suggestions?status=done',
      '/purchase/reports',
      '/purchase/workspace',
    ]) {
      const res = await client.request('GET', path)
      expect(res.status, path).toBe(200)
      expect(res.text, path).not.toContain('@!component')
    }
    expect((await client.request('GET', '/purchase/workspace')).text).toContain('Süresi dolacak sözleşmeler')
    expect((await client.request('GET', '/purchase/reports')).text).toContain('Sözleşme kullanımı')
  })
})
