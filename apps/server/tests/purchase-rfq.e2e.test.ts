/**
 * purchase modülü, beşinci dilim (Modül Kitapçığı 15): teklif isteği durum makinesi (15.5), en az
 * tedarikçi sayısı (15.10), üç tedarikçili RFQ'da tekliflerin yerel paraya çevrilip karşılaştırılması
 * ve en düşük olmayan seçilince gerekçe (iş kuralı 3, kabul 2), kazanandan taslak sipariş ve talep bağlantısı.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Rfq {
  id: string
  number: string
  status: string
  version: number
  orderId: string | null
  lines: Array<{ id: string; qty: string }>
  bids: Array<{ id: string; supplierId: string; isWinner: boolean }>
}
interface Comparison {
  lowestBidId: string | null
  bids: Array<{ bidId: string; supplierId: string; totalLocal: string; lowest: boolean; complete: boolean }>
  lines: Array<{ lowestBidId: string | null; offers: Array<{ bidId: string; unitPriceLocal: string }> }>
}

describe('Satın alma · teklif isteği ve karşılaştırma', () => {
  let harness: HttpHarness
  let companyId: string
  let variantId: string
  let s1: string
  let s2: string
  let s3: string
  const today = new Date().toISOString().slice(0, 10)

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const get = (id: string) => q<Rfq>('purchase.get-rfq.v1', { id })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'purchase'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    for (const [code, rate] of [['USD', '34.000000'], ['EUR', '36.000000']] as const)
      for (const type of ['buying', 'selling', 'effective_buying', 'effective_selling'])
        await run('base.set-currency-rate.v1', { currencyCode: code, date: today, type, rate })
    const taxes = await q<
      Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>
    >('base.list-taxes.v1', {})
    const vat20 = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'sale' && t.rate.numerator * 5 === t.rate.denominator)!
    const group = await run<{ id: string }>('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat20.id], purchaseTaxIds: [vat20.id] })
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'VANA-50',
      name: 'Vana DN50',
      type: 'stockable',
      uomCode: 'C62',
      taxGroupId: group.id,
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    const partner = async (name: string, taxNumber: string) =>
      (await run<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'TR', taxNumber, taxOfficeId, roles: ['supplier'] })).id
    s1 = await partner('Yerli Vana A.Ş.', '1234567808')
    s2 = await partner('Global Valve Ltd.', '1234578925')
    s3 = await partner('Euro Armatur GmbH', '1234590042')
    const s = await q<Record<string, unknown>>('purchase.get-settings.v1', {})
    await run('purchase.update-settings.v1', { ...s, rfqMinSuppliers: 3, requireAwardReason: true })
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('üç tedarikçili RFQ: teklifler yerel paraya çevrilir, en düşük olmayan seçilince gerekçe istenir (kabul 2)', async () => {
    // Talepten başlar: talep satırı teklif isteğine taşınır, kazanan siparişe bağlanır.
    const req = await run<{ id: string; version: number; lines: Array<{ id: string }> }>('purchase.create-requisition.v1', {
      lines: [{ variantId, qty: '10', estimatedPrice: '100' }],
    })
    const approved = await run<{ id: string; status: string }>('purchase.submit-requisition.v1', { id: req.id, version: req.version })
    expect(approved.status).toBe('approved')

    const two = await run<Rfq>('purchase.create-rfq.v1', { supplierIds: [s1, s2], lines: [{ variantId, qty: '10' }] })
    await expect(run('purchase.send-rfq.v1', { id: two.id, version: two.version })).rejects.toThrow(/en az 3 tedarikçi/)

    const draft = await run<Rfq>('purchase.create-rfq.v1', {
      supplierIds: [s1, s2, s3],
      deadline: today,
      lines: [{ variantId, qty: '10', estimatedPrice: '100', requisitionLineIds: [req.lines[0]!.id] }],
    })
    expect(draft.status).toBe('draft')
    const sent = await run<Rfq>('purchase.send-rfq.v1', { id: draft.id, version: draft.version })
    expect(sent.status).toBe('sent')
    const lineId = sent.lines[0]!.id
    const bid = (supplierId: string, currencyCode: string, unitPrice: string, extra: Record<string, unknown> = {}) =>
      run<Rfq>('purchase.save-bid.v1', { rfqId: draft.id, supplierId, currencyCode, leadDays: 7, lines: [{ rfqLineId: lineId, unitPrice, ...extra }] })
    await bid(s1, 'TRY', '105')
    await bid(s2, 'USD', '3')
    const withBids = await bid(s3, 'EUR', '3', { discount: '3,33' })
    expect(withBids.status).toBe('bids_received')
    // Teklifi olmayan tedarikçiden teklif girilemez.
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    const outsider = (await run<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Davetsiz Tedarik', countryCode: 'TR', taxNumber: '1234601153', taxOfficeId, roles: ['supplier'] })).id
    await expect(bid(outsider, 'TRY', '1')).rejects.toThrow(/Geçersiz girdi/)

    const cmp = await q<Comparison>('purchase.get-rfq-comparison.v1', { id: draft.id })
    const by = (s: string) => cmp.bids.find((b) => b.supplierId === s)!
    expect(by(s1).totalLocal).toBe('1050.00')
    expect(by(s2).totalLocal).toBe('1020.00')
    // 3 EUR, %3,33 iskonto → 29,00 EUR × 36 = 1.044,00 TL
    expect(by(s3).totalLocal).toBe('1044.00')
    expect(cmp.lowestBidId).toBe(by(s2).bidId)
    expect(by(s2).lowest).toBe(true)
    expect(cmp.lines[0]!.lowestBidId).toBe(by(s2).bidId)
    expect(cmp.lines[0]!.offers.find((o) => o.bidId === by(s2).bidId)!.unitPriceLocal).toBe('102.0000')

    const current = await get(draft.id)
    await expect(run('purchase.award-rfq.v1', { id: draft.id, version: current.version, bidId: by(s1).bidId })).rejects.toThrow(/gerekçe/)
    const awarded = await run<Rfq>('purchase.award-rfq.v1', {
      id: draft.id,
      version: current.version,
      bidId: by(s1).bidId,
      reason: 'Yerli üretici, garanti ve servis avantajı',
    })
    expect(awarded.status).toBe('awarded')
    expect(awarded.bids.find((b) => b.supplierId === s1)!.isWinner).toBe(true)
    const order = await q<{ status: string; supplierId: string; currencyCode: string; lines: Array<{ unitPrice: string; qtyOrdered: string; requisitionLineId: string | null }> }>(
      'purchase.get-order.v1',
      { id: awarded.orderId }
    )
    expect(order).toMatchObject({ status: 'draft', supplierId: s1, currencyCode: 'TRY' })
    expect(order.lines[0]).toMatchObject({ unitPrice: '105.0000', qtyOrdered: '10', requisitionLineId: req.lines[0]!.id })
    expect((await q<{ status: string }>('purchase.get-requisition.v1', { id: req.id })).status).toBe('done')
    await expect(run('purchase.cancel-rfq.v1', { id: draft.id, version: awarded.version })).rejects.toThrow(/iptal edilemez/)
  })

  it('ekranlar: liste, yeni teklif isteği (talepten), kayıt ve karşılaştırma', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    // Çoklu seçim: aynı alan adı birden çok kez gönderilir.
    const body = new URLSearchParams([
      ['_csrf', client.csrfToken],
      ['supplierIds', s1],
      ['supplierIds', s2],
      ['supplierIds', s3],
      ['currencyCode', 'TRY'],
      ['lineCount', '1'],
      ['l0_variantId', variantId],
      ['l0_qty', '4'],
    ]).toString()
    const created = await client.request('POST', '/purchase/rfqs', {
      body,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
    expect(created.status).toBe(303)
    const id = /\/purchase\/rfqs\/([^/?]+)/.exec(created.headers.get('location')!)![1]!
    const doc = await get(id)
    expect(doc.lines).toHaveLength(1)
    const sent = await client.request('POST', `/purchase/rfqs/${id}/actions/send`, { form: { _csrf: client.csrfToken, version: String(doc.version) } })
    expect(sent.status).toBe(303)
    const lineId = doc.lines[0]!.id
    const bid = await client.request('POST', `/purchase/rfqs/${id}/actions/bid`, {
      form: { _csrf: client.csrfToken, supplierId: s2, currencyCode: 'USD', leadDays: '10', [`p_${lineId}`]: '2,5' },
    })
    expect(bid.status).toBe(303)
    const page = await client.request('GET', `/purchase/rfqs/${id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Karşılaştırma')
    expect(page.text).toContain('Kazananı seç')
    const req = await run<{ id: string; version: number }>('purchase.create-requisition.v1', {
      lines: [{ variantId, qty: '2', suggestedSupplierId: s3 }],
    })
    await run('purchase.submit-requisition.v1', { id: req.id, version: req.version })
    const fromReq = await client.request('GET', `/purchase/rfqs/new?requisitionId=${req.id}`)
    expect(fromReq.status).toBe(200)
    expect(fromReq.text).toContain('Vana DN50')
    expect((await client.request('GET', `/purchase/requisitions/${req.id}`)).text).toContain('Teklif iste')
    for (const path of ['/purchase/rfqs', '/purchase/rfqs/new']) {
      const res = await client.request('GET', path)
      expect(res.status, path).toBe(200)
      expect(res.text, path).not.toContain('@!component')
    }
  })
})
