/**
 * purchase modülü, ikinci dilim (Modül Kitapçığı 15): onayda mal kabul emri (iş kuralı 4), kısmi
 * kabul (kabul 3) ve toleransı (iş kuralı 5), hizmet satırının kabulsüz sayılması, satın alma
 * iadesi (iş kuralı 8) ve kapatmada açık kabul emrinin iptali; stock ile uçtan uca.
 */
import Database from 'better-sqlite3'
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
    expect(delivery).toMatchObject({ type: 'return_out' })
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

  const events = (name: string) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare('SELECT payload FROM core_outbox WHERE event_name = ? ORDER BY rowid').all(name) as Array<{ payload: string }>
    file.close()
    return rows.map((r) => JSON.parse(r.payload) as { sourceId?: string; transferId?: string; entries?: Array<{ accountRole: string }> })
  }
  const onHand = (usage: string) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const row = file
      .prepare('SELECT COALESCE(SUM(CAST(q.qty AS REAL)), 0) AS n FROM stock_quants q JOIN stock_locations l ON l.id = q.location_id WHERE q.variant_id = ? AND l.usage = ? AND l.warehouse_id IS NOT NULL')
      .get(stockable, usage) as { n: number }
    file.close()
    return row.n
  }
  const returnOf = async (o: Order, qty: string, over: Record<string, unknown> = {}) => {
    const d = await run<Return>('purchase.create-return.v1', { orderId: o.id, lines: [{ orderLineId: o.lines[0]!.id, qty }], ...over })
    return run<Return>('purchase.confirm-return.v1', { id: d.id, version: d.version })
  }

  it('tedarikçiye iade müşteri sevki sayılmaz: sevk olayı ve satış maliyeti oluşmaz', async () => {
    const o = await confirmed([{ variantId: stockable, qty: '20', unitPrice: '10' }])
    await validate((await bySource('purchase.order', o.id))[0]!)
    const ret = await returnOf(o, '5')
    const [out] = await bySource('purchase.return', ret.id)
    await validate(out!)
    expect(events('stock.delivery-done.v1').some((e) => e.sourceId === ret.id)).toBe(false)
    expect(events('stock.return-shipped.v1').some((e) => e.sourceId === ret.id)).toBe(true)
    const roles = events('stock.valuation-posted.v1').filter((e) => e.transferId === out!.id).flatMap((e) => e.entries!.map((x) => x.accountRole))
    expect(roles).toEqual(['inventory'])
  })

  it('karantinada bekleyen mal tedarikçiye iade edilir, sağlam stok azalmaz', async () => {
    const o = await confirmed([{ variantId: stockable, qty: '8', unitPrice: '10' }])
    await validate((await bySource('purchase.order', o.id))[0]!)
    const [w] = await q<Array<{ id: string }>>('stock.list-warehouses.v1', {})
    await run('stock.move-to-quarantine.v1', { source: { type: 'quality.ncr', id: 'ncr-1', no: 'NCR-1' }, warehouseId: w!.id, date: '2026-12-02', lines: [{ variantId: stockable, qty: '3' }] })
    const good = onHand('internal')
    expect(onHand('quarantine')).toBe(3)
    const ret = await returnOf(o, '3', { fromQuarantine: true })
    const [out] = await bySource('purchase.return', ret.id)
    expect(out!.status).toBe('ready')
    await validate(out!)
    expect(onHand('quarantine')).toBe(0)
    expect(onHand('internal')).toBe(good)
  })

  it('stokta mal kabul belgesinden yapılan iade siparişe işlenir', async () => {
    const o = await confirmed([{ variantId: stockable, qty: '12', unitPrice: '10' }])
    const [t] = await bySource('purchase.order', o.id)
    await validate(t!)
    const back = await run<Transfer>('stock.return-transfer.v1', { id: t!.id, lines: [{ lineId: t!.lines[0]!.id, qty: '4' }] })
    expect(back.type).toBe('return_out')
    await run('stock.confirm-transfer.v1', { id: back.id })
    await validate(back)
    expect((await get(o.id)).lines[0]!.qtyReturned).toBe('4')
    const list = await q<Array<{ status: string; transferNo: string }>>('purchase.list-returns.v1', { orderId: o.id })
    expect(list).toMatchObject([{ status: 'confirmed', transferNo: back.number }])
  })

  it('iade emri stokta iptal edilirse iade de çıkan miktara iner', async () => {
    const o = await confirmed([{ variantId: stockable, qty: '10', unitPrice: '10' }])
    await validate((await bySource('purchase.order', o.id))[0]!)
    const full = await returnOf(o, '2')
    await run('stock.cancel-transfer.v1', { id: (await bySource('purchase.return', full.id))[0]!.id })
    await harness.drainOutbox()
    expect((await q<Return>('purchase.get-return.v1', { id: full.id })).status).toBe('cancelled')
    expect((await get(o.id)).lines[0]!.qtyReturned).toBe('0')

    const part = await returnOf(o, '6')
    await validate((await bySource('purchase.return', part.id))[0]!, '4')
    const rest = (await bySource('purchase.return', part.id)).find((x) => x.status !== 'done')!
    await run('stock.cancel-transfer.v1', { id: rest.id })
    expect((await harness.drainOutbox()).dead).toBe(0)
    expect(await q<Return>('purchase.get-return.v1', { id: part.id })).toMatchObject({ status: 'confirmed', lines: [{ qty: '4' }] })
    expect((await get(o.id)).lines[0]!.qtyReturned).toBe('4')
  })

  it('ekrandan: karantina seçeneği iadeye kaydedilir, kabul emri düğmesi emri açar', async () => {
    const o = await confirmed([{ variantId: stockable, qty: '5', unitPrice: '10' }])
    const [t] = await bySource('purchase.order', o.id)
    await run('stock.cancel-transfer.v1', { id: t!.id })
    await harness.drainOutbox()
    const web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    const page = await web.get(`/purchase/orders/${o.id}`)
    expect(page.text).toContain('Mal kabul emri aç')
    expect(page.text).toContain('id="act-request-receipt"')
    const opened = await web.post(`/purchase/orders/${o.id}/actions/request-receipt`, { version: String((await get(o.id)).version) })
    expect(opened.status).toBe(303)
    const again = (await bySource('purchase.order', o.id)).find((x) => x.status !== 'cancelled')!
    await validate(again)

    expect((await web.get(`/purchase/returns/new?orderId=${o.id}`)).text).toContain('Karantinadaki malı iade et')
    const saved = await web.post('/purchase/returns', { orderId: o.id, returnDate: '', reason: '', fromQuarantine: 'true', [`qty_${o.lines[0]!.id}`]: '1' })
    expect(saved.status).toBe(303)
    const [ret] = await q<Array<{ id: string }>>('purchase.list-returns.v1', { orderId: o.id })
    expect(await q('purchase.get-return.v1', { id: ret!.id })).toMatchObject({ fromQuarantine: true })
  })

  it('iptal edilen mal kabul emrinin yerine kalan miktar için yenisi açılır', async () => {
    const o = await confirmed([{ variantId: stockable, qty: '10', unitPrice: '10' }])
    await validate((await bySource('purchase.order', o.id))[0]!, '4')
    const open = async () => (await bySource('purchase.order', o.id)).filter((x) => x.status !== 'done' && x.status !== 'cancelled')
    await run('stock.cancel-transfer.v1', { id: (await open())[0]!.id })
    await harness.drainOutbox()
    const r = await run<{ transferNo: string }>('purchase.request-order-receipt.v1', { id: o.id, version: (await get(o.id)).version })
    expect(await open()).toMatchObject([{ number: r.transferNo, lines: [{ qtyDemand: '6.000' }] }])
    // Açık emir varken ikinci istek yenisini açmaz.
    expect(await run('purchase.request-order-receipt.v1', { id: o.id, version: (await get(o.id)).version })).toEqual(r)
    await validate((await open())[0]!)
    expect((await get(o.id)).receiptStatus).toBe('full')
  })

  it('stok kuruluyken elle mal kabulü reddedilir', async () => {
    const o = await confirmed([{ variantId: stockable, qty: '10', unitPrice: '10' }])
    await expect(
      run('purchase.record-manual-receipt.v1', { id: o.id, version: o.version, lines: [{ lineId: o.lines[0]!.id, qty: '1' }] })
    ).rejects.toThrow(/Stok modülü kurulu/)
  })
})
