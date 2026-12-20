/**
 * purchase modülü, ikinci dilim (Modül Kitapçığı 15): onayda mal kabul emri (iş kuralı 4), kısmi
 * kabul (kabul 3) ve toleransı (iş kuralı 5), hizmet satırının kabulsüz sayılması, satın alma
 * iadesi (iş kuralı 8) ve kapatmada açık kabul emrinin iptali; stock ile uçtan uca.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Transfer {
  id: string
  number: string
  status: string
  type: string
  lines: Array<{ id: string; qtyDemand: string; qtyDone: string }>
}
interface Order {
  id: string
  number: string
  status: string
  version: number
  receiptStatus: string
  lines: Array<{ id: string; qtyOrdered: string; qtyReceived: string; qtyReturned: string }>
  moves: Array<{ kind: string; sourceType: string; sourceNo: string; qty: string; cancelled: boolean }>
}
interface Return {
  id: string
  number: string
  status: string
  version: number
  transferNo: string
  lines: Array<{ id: string; orderLineId: string; qty: string; returnable: string }>
}

describe('Satın alma · mal kabul ve iade (stock kurulu)', () => {
  let harness: HttpHarness
  let companyId: string
  let supplier: string
  let stockable: string
  let service: string

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const get = (id: string) => q<Order>('purchase.get-order.v1', { id })
  const bySource = (type: string, id: string) => q<Transfer[]>('stock.list-transfers-by-source.v1', { type, id })
  const confirmed = async (lines: unknown[]) => {
    const o = await run<Order>('purchase.create-order.v1', { supplierId: supplier, orderDate: '2026-12-01', lines })
    return run<Order>('purchase.confirm-order.v1', { id: o.id, version: o.version })
  }
  const validate = async (t: Transfer, qtyDone?: string) => {
    await run('stock.validate-transfer.v1', {
      id: t.id,
      ...(qtyDone ? { lines: [{ lineId: t.lines[0]!.id, qtyDone }] } : {}),
    })
    expect((await harness.drainOutbox()).dead).toBe(0)
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'purchase'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    await run('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })
    const taxes = await q<
      Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>
    >('base.list-taxes.v1', {})
    const vat20 = taxes.find(
      (t) => t.type === 'vat' && t.isActive && t.scope !== 'sale' && t.rate.numerator * 5 === t.rate.denominator
    )!
    const group = await run<{ id: string }>('product.create-tax-group.v1', {
      code: 'KDV20',
      name: 'KDV %20',
      saleTaxIds: [vat20.id],
      purchaseTaxIds: [vat20.id],
    })
    const product = async (code: string, type: string) => {
      const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
        code,
        name: code,
        type,
        uomCode: 'C62',
        taxGroupId: group.id,
      })
      await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
      return p.variants[0]!.id
    }
    stockable = await product('HAM-01', 'stockable')
    service = await product('NAKLIYE', 'service')
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    supplier = (
      await run<{ id: string }>('contacts.create-partner.v1', {
        kind: 'company',
        name: 'Tedarik Metal A.Ş.',
        countryCode: 'TR',
        taxNumber: '1234567808',
        taxOfficeId,
        roles: ['supplier'],
      })
    ).id
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('onayda mal kabul emri açılır, kısmi kabul siparişe işlenir, hizmet satırı kabul edilmiş sayılır (kabul 3)', async () => {
    const o = await confirmed([
      { variantId: stockable, qty: '100', unitPrice: '10' },
      { variantId: service, qty: '1', unitPrice: '250' },
    ])
    expect(o.status).toBe('confirmed')
    const [t] = await bySource('purchase.order', o.id)
    expect(t).toMatchObject({ type: 'receipt' })
    expect(t!.lines).toHaveLength(1)
    // Hizmet satırı stok emrine girmez, kabul edilmiş sayılır.
    expect(o.lines[1]!.qtyReceived).toBe('1')
    expect(o.receiptStatus).toBe('partial')

    await validate(t!, '60')
    const after = await get(o.id)
    expect(after.lines[0]!.qtyReceived).toBe('60')
    expect(after.receiptStatus).toBe('partial')
    expect(after.status).toBe('confirmed')
    expect(after.moves.filter((m) => m.sourceType === 'stock.receipt').map((m) => m.qty)).toEqual(['60'])

    // Kalan miktarın emri kabul edilince sipariş tamamlanır (finance kurulu değil).
    const open = (await bySource('purchase.order', o.id)).find((x) => x.status !== 'done' && x.status !== 'cancelled')
    expect(open).toBeDefined()
    await validate(open!)
    const done = await get(o.id)
    expect(done.lines[0]!.qtyReceived).toBe('100')
    expect(done.receiptStatus).toBe('full')
    expect(done.status).toBe('done')
  })

  it('iade kabul edilmiş miktarı aşamaz; onaylanınca tedarikçiye sevk emri açılır (iş kuralı 8)', async () => {
    const o = await confirmed([{ variantId: stockable, qty: '50', unitPrice: '10' }])
    const [t] = await bySource('purchase.order', o.id)
    await validate(t!, '30')
    const lineId = o.lines[0]!.id
    await expect(
      run('purchase.create-return.v1', { orderId: o.id, reason: 'Hasarlı', lines: [{ orderLineId: lineId, qty: '31' }] })
    ).rejects.toThrow(/Geçersiz girdi/)
    const draft = await run<Return>('purchase.create-return.v1', {
      orderId: o.id,
      reason: 'Hasarlı',
      lines: [{ orderLineId: lineId, qty: '10' }],
    })
    expect(draft.status).toBe('draft')
    expect(draft.lines[0]!.returnable).toBe('30')
    const ret = await run<Return>('purchase.confirm-return.v1', { id: draft.id, version: draft.version })
    expect(ret.status).toBe('confirmed')
    expect(ret.transferNo).not.toBe('')
    const [delivery] = await bySource('purchase.return', ret.id)
    expect(delivery).toMatchObject({ type: 'delivery' })
    expect((await get(o.id)).lines[0]!.qtyReturned).toBe('10')

    // İkinci iade kalan 20'yi aşamaz.
    await expect(
      run('purchase.create-return.v1', { orderId: o.id, lines: [{ orderLineId: lineId, qty: '21' }] })
    ).rejects.toThrow()
    const list = await q<Array<{ id: string }>>('purchase.list-returns.v1', { orderId: o.id })
    expect(list.map((r) => r.id)).toEqual([ret.id])
  })

  it('kapatılan siparişte açık mal kabul emri iptal edilir; iptal edilen onaylı siparişin emri de iptal olur', async () => {
    const a = await confirmed([{ variantId: stockable, qty: '20', unitPrice: '10' }])
    const [t] = await bySource('purchase.order', a.id)
    await validate(t!, '5')
    const before = await get(a.id)
    const closed = await run<Order>('purchase.close-order.v1', { id: a.id, version: before.version })
    expect(closed.status).toBe('done')
    const transfers = await bySource('purchase.order', a.id)
    expect(transfers.filter((x) => x.status !== 'done').every((x) => x.status === 'cancelled')).toBe(true)

    const b = await confirmed([{ variantId: stockable, qty: '20', unitPrice: '10' }])
    const cancelled = await run<Order>('purchase.cancel-order.v1', { id: b.id, version: b.version, reason: 'Vazgeçildi' })
    expect(cancelled.status).toBe('cancelled')
    expect((await bySource('purchase.order', b.id)).map((x) => x.status)).toEqual(['cancelled'])
  })

  it('stok kuruluyken elle mal kabulü reddedilir', async () => {
    const o = await confirmed([{ variantId: stockable, qty: '10', unitPrice: '10' }])
    await expect(
      run('purchase.record-manual-receipt.v1', { id: o.id, version: o.version, lines: [{ lineId: o.lines[0]!.id, qty: '1' }] })
    ).rejects.toThrow(/Stok modülü kurulu/)
  })
})
