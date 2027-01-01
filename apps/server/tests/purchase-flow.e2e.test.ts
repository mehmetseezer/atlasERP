/**
 * Satın almanın takibi (ADR-0072): talepler tedarikçiye göre birleşip siparişe döner; sipariş e-postayla gider, teyit alınır ve
 * söz verilen gün depoya yansır; malı gelen talep edene haber verilir; teklif isteği kalem kalem sonuçlanır; faturası
 * beklenenler tek listeden faturalanır; sabah hatırlatmaları.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Katalog-Sifre-26X'

interface Line { id: string; variantId: string; qtyOrdered: string; unitPrice: string; priceSource: string; discount: string }
interface Order { id: string; number: string; status: string; version: number; supplierId: string; sentAt: string; sentTo: string; acknowledgedAt: string; promisedDate: string; supplierRef: string; billStatus: string; lines: Line[] }
interface Requisition { id: string; number: string; status: string; version: number; lines: Array<{ id: string; orderId: string | null; orderLineId: string | null; progress: string; dueDate: string }> }
interface Rfq { id: string; number: string; status: string; version: number; winnerBidId: string | null; mailedSupplierIds: string[]; orders: Array<{ id: string; supplierName: string }>; lines: Array<{ id: string; variantId: string }>; bids: Array<{ id: string; supplierId: string; isWinner: boolean }> }
type Transfer = { id: string; status: string; scheduledDate: string; lines: Array<{ id: string }> }

/** Şirket günü (Türkiye) */
const day = (offset = 0) => new Date(Date.now() + 3 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10)

describe('Satın alma · işin takibi', () => {
  let harness: HttpHarness
  let companyId: string
  let metal: string
  let hirdavat: string
  let bearing: string
  let screw: string
  let buyer: string
  let worker: string

  const run = <T = Order>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T = Order>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const getOrder = (id: string) => q('purchase.get-order.v1', { id })
  const getReq = (id: string) => q<Requisition>('purchase.get-requisition.v1', { id })
  const pool = () => q<Array<{ lineId: string; requisitionId: string; supplierId: string | null; rfq: unknown; offers: Array<{ supplierId: string; unitPrice: string }> }>>('purchase.list-requisition-pool.v1', {})
  const confirmed = async (over: Record<string, unknown> = {}) => {
    const o = await run('purchase.create-order.v1', { supplierId: metal, lines: [{ variantId: bearing, qty: '10' }], ...over }, buyer)
    return run('purchase.confirm-order.v1', { id: o.id, version: o.version })
  }
  const approved = async (lines: unknown[], over: Record<string, unknown> = {}) => {
    let r = await run<Requisition>('purchase.create-requisition.v1', { neededBy: day(10), lines, ...over }, worker)
    r = await run<Requisition>('purchase.submit-requisition.v1', { id: r.id, version: r.version }, worker)
    return r.status === 'submitted' ? run<Requisition>('purchase.approve-requisition.v1', { id: r.id, version: r.version }) : r
  }
  const transfers = (id: string) => q<Transfer[]>('stock.list-transfers-by-source.v1', { type: 'purchase.order', id })
  const receive = async (id: string, qtyDone?: string) => {
    const t = (await transfers(id)).find((x) => x.status !== 'done' && x.status !== 'cancelled')!
    await run('stock.validate-transfer.v1', { id: t.id, ...(qtyDone ? { lines: [{ lineId: t.lines[0]!.id, qtyDone }] } : {}) })
    expect((await harness.drainOutbox()).dead).toBe(0)
  }
  const inbox = (userId: string, kind: string) => {
    const db = new Database(harness.dbFile, { readonly: true })
    const rows = db.prepare('SELECT title, body FROM core_notifications WHERE user_id = ? AND kind = ? ORDER BY rowid').all(userId, kind) as Array<{ title: string; body: string }>
    db.close()
    return rows
  }
  const login = async (email = 'alici@acme.test', password = PASSWORD) => {
    const client = harness.client()
    await client.login(email, password)
    await client.get('/purchase/workspace')
    return client
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'finance', 'purchase'], env: { ATLAS_MAIL_TRANSPORT: 'log' } })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    await run('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })
    const taxes = await q<Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>>('base.list-taxes.v1', {})
    const vat = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator)!.id
    const taxGroupId = (await run<{ id: string }>('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat], purchaseTaxIds: [vat] })).id
    const product = async (code: string, name: string) => {
      const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { code, name, type: 'stockable', uomCode: 'C62', taxGroupId })
      await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
      return p.variants[0]!.id
    }
    bearing = await product('RULMAN', 'Rulman 6204')
    screw = await product('VIDA', 'Vida M8')
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    const supplier = async (name: string, taxNumber: string, email: string) =>
      (await run<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'TR', taxNumber, taxOfficeId, email, roles: ['supplier'] })).id
    metal = await supplier('Tedarik Metal A.Ş.', '1234567808', 'satis@metal.test')
    hirdavat = await supplier('Usta Hırdavat Ltd.', '9876543217', 'satis@hirdavat.test')
    const price = (supplierId: string, variantId: string, unitPrice: string, over = {}) => run('purchase.create-supplier-price.v1', { supplierId, variantId, unitPrice, currencyCode: 'TRY', leadDays: 5, ...over })
    await price(metal, bearing, '100', { isPreferred: true })
    await price(metal, bearing, '80', { minQty: '50', isPreferred: true })
    await price(hirdavat, bearing, '90')
    await price(hirdavat, screw, '2')
    await run('base.add-business-roles.v1', {})
    const roles = new Map((await q<Array<{ id: string; name: string }>>('base.list-roles.v1', {})).map((r) => [r.name, r.id]))
    const user = async (name: string, email: string, roleIds: string[]) => (await run<{ id: string }>('base.create-user.v1', { name, email, password: PASSWORD, roleIds })).id
    buyer = await user('Alıcı', 'alici@acme.test', [roles.get('Satın alma uzmanı')!])
    const ask = await run<{ id: string }>('base.create-role.v1', { name: 'Talep eden', permissions: ['purchase.requisition.read', 'purchase.requisition.create', 'purchase.requisition.update', 'purchase.requisition.submit', 'product.product.read', 'contacts.partner.read', 'base.approval.read'] })
    worker = await user('Usta', 'usta@acme.test', [ask.id])
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('satın alınacaklar tek siparişte birleşir; malı gelen talep edene haber verilir', async () => {
    const first = await approved([{ variantId: bearing, qty: '30' }, { variantId: screw, qty: '100' }])
    const second = await approved([{ variantId: bearing, qty: '25' }], { neededBy: day(4) })
    const lines = await pool()
    // İhtiyaç günü yakın olan önce; tercihli tedarikçi önerilir, teklifler ucuzdan pahalıya.
    expect(lines.map((l) => l.requisitionId)).toEqual([second.id, first.id, first.id])
    expect(lines[0]).toMatchObject({ supplierId: metal, offers: [{ supplierId: hirdavat }, { supplierId: metal }] })

    const client = await login()
    const page = await client.get('/purchase/to-buy')
    expect(page.text).toContain('En uygun Usta Hırdavat Ltd.')
    expect((await client.post('/purchase/to-buy', {})).status).toBe(422)
    const made = await client.post('/purchase/to-buy', { lines: lines.map((l) => l.lineId), ...Object.fromEntries(lines.map((l) => [`s_${l.lineId}`, l.supplierId ?? ''])) })
    expect(made.status).toBe(303)
    expect((await client.get(made.headers.get('location')!)).text).toContain('2 taslak sipariş açıldı')
    const at = await getReq(first.id)
    const order = await getOrder(at.lines[0]!.orderId!)
    // 30 + 25 tek satır: toplam miktar 50 kademesinin fiyatını alır.
    expect(order.lines).toMatchObject([{ variantId: bearing, qtyOrdered: '55', unitPrice: '80.0000' }])
    expect((await getReq(second.id)).lines[0]!.orderId).toBe(order.id)
    expect(at.lines.map((l) => l.progress)).toEqual(['draft', 'draft'])
    expect(await pool()).toEqual([])

    await run('purchase.confirm-order.v1', { id: order.id, version: order.version })
    expect((await getReq(second.id)).lines[0]).toMatchObject({ progress: 'ordered', dueDate: day(4) })
    await receive(order.id, '20')
    expect(inbox(worker, 'purchase.requisition-status').filter((n) => `${n.title} ${n.body}`.includes('bir kısmı geldi'))).toHaveLength(2)
    expect((await getReq(second.id)).lines[0]!.progress).toBe('partial')
  })

  it('siparişten çıkarılan satırın talebi yeniden satın alınacaklara düşer', async () => {
    const r = await approved([{ variantId: bearing, qty: '5' }, { variantId: screw, qty: '5' }])
    const { orders } = await run<{ orders: Array<{ id: string }> }>('purchase.order-pool-lines.v1', { lines: r.lines.map((l) => ({ lineId: l.id, supplierId: hirdavat })) }, buyer)
    const client = await login()
    let o = await getOrder(orders[0]!.id)
    const edited = await client.post(`/purchase/orders/${o.id}`, { version: String(o.version), supplierId: hirdavat, expectedDate: day(7), [`qty_${o.lines[0]!.id}`]: '8', [`price_${o.lines[0]!.id}`]: '85,5' })
    expect(edited.status).toBe(303)
    o = await getOrder(o.id)
    expect(o.lines[0]).toMatchObject({ qtyOrdered: '8', unitPrice: '85.5000', priceSource: 'manual' })
    // Satırlar yeniden yazılsa da talep bağı kopmaz.
    expect((await getReq(r.id)).lines.map((l) => l.orderLineId)).toEqual(o.lines.map((l) => l.id))
    expect((await client.post(`/purchase/orders/${o.id}/lines/${o.lines[1]!.id}/delete`, { version: String(o.version) })).status).toBe(303)
    expect((await pool()).map((l) => l.lineId)).toEqual([r.lines[1]!.id])
    await run('purchase.order-pool-lines.v1', { lines: [{ lineId: r.lines[1]!.id, supplierId: hirdavat }] }, buyer)
  })

  it('sipariş e-postayla gider, teyit alınır, verilen gün mal kabul emrine yansır', async () => {
    const draft = await run('purchase.create-order.v1', { supplierId: metal, lines: [{ variantId: bearing, qty: '10', unitPrice: '120' }] }, buyer)
    const client = await login()
    const before = await client.get(`/purchase/orders/${draft.id}`)
    expect(before.text).toContain('başka tedarikçide daha ucuz')
    expect(before.text).toContain('Usta Hırdavat Ltd. daha ucuz: 90,00 TRY')
    const mail = { recipient: 'satis@metal.test', subject: 'Sipariş', body: 'Ektedir.' }
    await expect(run('purchase.email-order.v1', { id: draft.id, version: draft.version, ...mail }, buyer)).rejects.toThrow('onaylanmış')
    let o = await run('purchase.confirm-order.v1', { id: draft.id, version: draft.version })
    const page = await client.get(`/purchase/orders/${o.id}`)
    expect(page.text).toContain('Sipariş tedarikçiye gönderilmedi')
    expect(page.text).toContain('value="satis@metal.test"')
    const pdf = await client.get(`/purchase/orders/${o.id}/pdf`)
    expect(pdf.text.startsWith('%PDF-')).toBe(true)
    expect((await client.post(`/purchase/orders/${o.id}/actions/email`, { version: String(o.version), ...mail })).status).toBe(303)
    o = await getOrder(o.id)
    expect(o).toMatchObject({ sentTo: 'satis@metal.test', sentAt: expect.stringContaining('T'), acknowledgedAt: '' })

    // Günü belli olmayan sipariş günsüz teyit edilemez; geçmiş gün yazılamaz.
    const ack = (body: Record<string, string>) => client.post(`/purchase/orders/${o.id}/actions/acknowledge`, { version: String(o.version), ...body })
    expect((await ack({})).text).toContain('tedarikçinin verdiği günü yazın')
    expect((await ack({ date: day(-1) })).status).toBe(422)
    expect((await ack({ date: day(6), supplierRef: 'MT-77' })).status).toBe(303)
    o = await getOrder(o.id)
    expect(o).toMatchObject({ promisedDate: day(6), supplierRef: 'MT-77', acknowledgedAt: expect.stringContaining('T') })
    expect((await transfers(o.id)).map((t) => t.scheduledDate)).toEqual([day(6)])
    expect((await client.get(`/purchase/orders/${o.id}`)).text).toContain('Mal bekleniyor')
    // Satın alma uzmanı rolü olmayan gönderemez.
    await expect(run('purchase.email-order.v1', { id: o.id, version: o.version, ...mail }, worker)).rejects.toThrow()
  })

  it('kalemler ayrı tedarikçilere verilir; kazanan fiyat listeye yazılır, verilmeyen kalem talebe döner', async () => {
    const r = await approved([{ variantId: bearing, qty: '10' }, { variantId: screw, qty: '200' }])
    const client = await login()
    const asked = await client.post('/purchase/to-buy/rfq', { lines: r.lines.map((l) => l.id) })
    expect(asked.status).toBe(303)
    const draft = (await client.get(asked.headers.get('location')!)).text
    for (const l of r.lines) expect(draft).toContain(`value="${l.id}"`)
    let rfq = await run<Rfq>('purchase.create-rfq.v1', { supplierIds: [metal, hirdavat], deadline: day(5), lines: [{ variantId: bearing, qty: '10', requisitionLineIds: [r.lines[0]!.id] }, { variantId: screw, qty: '200', requisitionLineIds: [r.lines[1]!.id] }] }, buyer)
    // Taslak değişince talep bağı yeni satırlara taşınır.
    rfq = await run<Rfq>('purchase.update-rfq.v1', { id: rfq.id, version: rfq.version, supplierIds: [metal, hirdavat], deadline: day(5), lines: [{ variantId: bearing, qty: '12', requisitionLineIds: [r.lines[0]!.id] }, { variantId: screw, qty: '200', requisitionLineIds: [r.lines[1]!.id] }] }, buyer)
    expect((await pool()).every((l) => l.rfq)).toBe(true)
    expect((await getReq(r.id)).lines.map((l) => l.progress)).toEqual(['rfq', 'rfq'])

    const sent = await client.post(`/purchase/rfqs/${rfq.id}/actions/email`, { version: String(rfq.version), subject: 'Teklif', body: 'Ektedir', mailTo: [metal, hirdavat], [`to_${metal}`]: 'satis@metal.test', [`to_${hirdavat}`]: 'satis@hirdavat.test' })
    expect(sent.status).toBe(303)
    rfq = await q<Rfq>('purchase.get-rfq.v1', { id: rfq.id })
    expect(rfq).toMatchObject({ status: 'sent', mailedSupplierIds: expect.arrayContaining([metal, hirdavat]) })
    expect((await client.get(`/purchase/rfqs/${rfq.id}/pdf/${metal}`)).text.startsWith('%PDF-')).toBe(true)

    const [a, b] = [rfq.lines[0]!.id, rfq.lines[1]!.id]
    const bid = (supplierId: string, prices: [string, string]) => run<Rfq>('purchase.save-bid.v1', { rfqId: rfq.id, supplierId, currencyCode: 'TRY', leadDays: 3, lines: [{ rfqLineId: a, unitPrice: prices[0], discount: '10' }, { rfqLineId: b, unitPrice: prices[1] }] }, buyer)
    await bid(metal, ['95', '3'])
    rfq = await bid(hirdavat, ['99', '1.8'])
    const of = (s: string) => rfq.bids.find((x) => x.supplierId === s)!.id
    const award = (lines: unknown[], over = {}) => run<Rfq>('purchase.award-rfq.v1', { id: rfq.id, version: rfq.version, lines, ...over }, buyer)
    // Satırda ucuzu varken pahalısını seçmek gerekçe ister.
    await expect(award([{ rfqLineId: a, bidId: of(hirdavat) }, { rfqLineId: b, bidId: of(metal) }])).rejects.toThrow(/gerekçe/)
    expect((await client.get(`/purchase/rfqs/${rfq.id}`)).text).toContain('Tümünü seç')
    const won = await client.post(`/purchase/rfqs/${rfq.id}/actions/award`, { version: String(rfq.version), [`w_${a}`]: of(metal), [`w_${b}`]: of(hirdavat), savePrices: 'true' })
    expect(won.status).toBe(303)
    rfq = await q<Rfq>('purchase.get-rfq.v1', { id: rfq.id })
    expect(rfq).toMatchObject({ status: 'awarded', winnerBidId: null })
    expect(rfq.orders).toHaveLength(2)
    expect((await getReq(r.id)).lines.map((l) => l.orderId)).toEqual(rfq.orders.map((o) => o.id))
    const prices = await q<Array<{ variantId: string; unitPrice: string; minQty: string }>>('purchase.list-supplier-prices.v1', { supplierId: metal })
    expect(prices.find((p) => p.variantId === bearing && Number(p.minQty) === 0)).toMatchObject({ unitPrice: '85.5000' })
  })

  it('kimseye verilmeyen kalem yeniden satın alınacaklara düşer', async () => {
    const r = await approved([{ variantId: bearing, qty: '1' }, { variantId: screw, qty: '1' }])
    let rfq = await run<Rfq>('purchase.create-rfq.v1', { supplierIds: [metal, hirdavat], lines: r.lines.map((l, i) => ({ variantId: i ? screw : bearing, qty: '1', requisitionLineIds: [l.id] })) }, buyer)
    rfq = await run<Rfq>('purchase.send-rfq.v1', { id: rfq.id, version: rfq.version }, buyer)
    rfq = await run<Rfq>('purchase.save-bid.v1', { rfqId: rfq.id, supplierId: metal, lines: rfq.lines.map((l) => ({ rfqLineId: l.id, unitPrice: '5' })) }, buyer)
    await run<Rfq>('purchase.award-rfq.v1', { id: rfq.id, version: rfq.version, lines: [{ rfqLineId: rfq.lines[0]!.id, bidId: rfq.bids[0]!.id }] }, buyer)
    expect((await pool()).map((l) => [l.lineId, l.rfq])).toEqual([[r.lines[1]!.id, null]])
    await run('purchase.order-pool-lines.v1', { lines: [{ lineId: r.lines[1]!.id, supplierId: hirdavat }] }, buyer)
  })

  it('faturası beklenenler listeden faturalanır; borç ve vade tedarikçi kutusunda görünür', async () => {
    const o = await confirmed()
    const list = () => q<{ rows: Array<{ orderId: string; amount: string; draftBillId: string | null }> }>('purchase.list-billable-orders.v1', {})
    expect((await list()).rows.some((r) => r.orderId === o.id)).toBe(false)
    await receive(o.id)
    const amount = Number((await getOrder(o.id)).lines[0]!.unitPrice) * 10 * 1.2
    expect((await list()).rows.find((r) => r.orderId === o.id)).toMatchObject({ amount: amount.toFixed(2), draftBillId: null })
    const client = await login()
    expect((await client.get('/purchase/billing')).text).toContain(o.number)
    const billed = await client.post('/purchase/billing', { orderIds: o.id })
    expect(billed.headers.get('location')).toContain('/finance/bills/')
    const { draftBillId } = (await list()).rows.find((r) => r.orderId === o.id) ?? {}
    const bill = await q<{ id: string; version: number }>('finance.get-vendor-bill.v1', { id: draftBillId! })
    const posted = await run<{ id: string; version: number }>('finance.update-vendor-bill.v1', { id: bill.id, version: bill.version, partnerId: metal, supplierInvoiceNo: 'MT-1', invoiceDate: day(-40), dueDate: day(-10) })
    await run('finance.post-vendor-bill.v1', { id: bill.id, version: posted.version })
    expect((await harness.drainOutbox()).dead).toBe(0)
    const card = await q<{ payable: string; overdue: string }>('purchase.get-supplier-card.v1', { supplierId: metal }, buyer)
    expect(card).toMatchObject({ payable: amount.toFixed(2), overdue: amount.toFixed(2) })
    const page = (await client.get(`/purchase/orders/${o.id}`)).text
    expect(page).toContain('Tedarikçiye borç')
    expect(page).toContain('Ödemenin vadesi geçti')
  })

  it('sabah hatırlatmaları: geciken teslim ve teyitsiz sipariş alıcıya bir kez bildirilir', async () => {
    const settings = await q<{ version: number }>('purchase.get-settings.v1', {})
    await run('purchase.update-settings.v1', { version: settings.version, ackDays: 0 })
    const late = await confirmed({ orderDate: day(-5), expectedDate: day(-1) })
    const quiet = await confirmed({ expectedDate: day(9) })
    await run('purchase.mark-order-sent.v1', { id: quiet.id, version: quiet.version }, buyer)
    await harness.runSchedule('purchase.reminders')
    await harness.drainJobs()
    expect(inbox(buyer, 'purchase.order-late')).toMatchObject([{ body: `Tedarik Metal A.Ş. · ${late.number}` }])
    expect(inbox(buyer, 'purchase.order-unacknowledged')).toMatchObject([{ body: expect.stringContaining(quiet.number) }])
    await expect(run('purchase.send-reminders.v1', {}, buyer)).rejects.toThrow()
    const client = await login()
    expect((await client.get('/purchase/workspace')).text).toContain('Teslim 1 gün gecikti')
    for (const view of ['late', 'to_send', 'unacknowledged', 'to_receive']) expect((await client.get(`/purchase/orders?status=${view}`)).status, view).toBe(200)
    expect((await client.get('/purchase/orders?status=unacknowledged')).text).toContain(quiet.number)
    expect((await client.get('/purchase/orders?status=unacknowledged')).text).not.toContain(late.number)
  })

  it('sipariş bugünün fiyatıyla kopyalanır', async () => {
    const o = await confirmed()
    const client = await login()
    const copied = await client.post(`/purchase/orders/${o.id}/actions/copy`, { version: String(o.version) })
    expect(copied.headers.get('location')).toContain('saved=copied')
    const id = /orders\/([^?]+)/.exec(copied.headers.get('location')!)![1]!
    expect(await getOrder(id)).toMatchObject({ status: 'draft', supplierId: metal, sentAt: '', lines: [{ qtyOrdered: '10' }] })
  })
})
