/**
 * sales modülü, üçüncü dilim (Modül Kitapçığı sales): iade siparişi (iş kuralı 11), proforma
 * (iş kuralı 12), raporlar ve satış yönetimi çalışma alanı.
 *
 * Sevk bilgisi stock modülünün olayıyla gelir; stock henüz yazılmadığı için olay satışın beklediği
 * biçimde teslim edilir (harness.deliverEvent).
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Order {
  id: string
  number: string
  status: string
  version: number
  proformaNo: string
  lines: Array<{ id: string; qty: string; qtyDelivered: string; qtyReturned: string }>
}
interface Return {
  id: string
  number: string
  status: string
  version: number
  lines: Array<{ orderLineId: string; qty: string; condition: string }>
}

describe('Satış · iade, proforma, raporlar ve çalışma alanı', () => {
  let harness: HttpHarness
  let companyId: string
  let variantId: string
  let customer: string
  let order: Order

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const getOrder = (id: string) => q<Order>('sales.get-order.v1', { id })
  let seq = 0
  const deliver = (o: Order, qty: string) =>
    harness.deliverEvent(
      'stock.delivery-done.v1',
      {
        transferId: `01DLV${String(++seq).padStart(21, '0')}`,
        transferNo: `SV-2026-${String(seq).padStart(5, '0')}`,
        warehouseId: '01WH0000000000000000000000',
        doneDate: '2026-12-19',
        sourceType: 'sales.order',
        sourceId: o.id,
        lines: [{ lineId: 'L1', sourceLineId: o.lines[0]!.id, variantId: '01VAR000000000000000000000', qty, uomCode: 'C62', lots: [] }],
      },
      companyId,
      `01EVT${String(seq).padStart(21, '0')}`
    )

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'SU-05',
      name: 'Su 0,5 L',
      type: 'stockable',
      uomCode: 'C62',
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
    const list = await run<{ id: string }>('product.create-pricelist.v1', {
      code: 'GENEL',
      name: 'Genel',
      currencyCode: 'TRY',
      isDefault: true,
      priority: 50,
    })
    await run('product.save-pricelist-item.v1', { pricelistId: list.id, appliesTo: 'all', price: '100' })
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    customer = (
      await run<{ id: string }>('contacts.create-partner.v1', {
        kind: 'company',
        name: 'Delta Gıda A.Ş.',
        countryCode: 'TR',
        taxNumber: '1234567808',
        taxOfficeId,
        roles: ['customer'],
      })
    ).id
    const draft = await run<Order>('sales.create-order.v1', {
      customerId: customer,
      documentDate: new Date().toISOString().slice(0, 10),
      lines: [{ variantId, qty: '10' }],
    })
    await run('sales.confirm-order.v1', { id: draft.id, version: draft.version })
    order = await getOrder(draft.id)
    await deliver(order, '6')
    order = await getOrder(order.id)
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('iade sevk edilen miktarı aşamaz; onaylanınca iade miktarı yazılır ve olay yayımlanır (iş kuralı 11)', async () => {
    expect(order.lines[0]!.qtyDelivered).toBe('6')
    const returnable = await q<Array<{ orderLineId: string; qtyReturnable: string }>>(
      'sales.list-returnable-lines.v1',
      { orderId: order.id }
    )
    expect(returnable).toEqual([expect.objectContaining({ orderLineId: order.lines[0]!.id, qtyReturnable: '6' })])

    await expect(
      run('sales.create-return.v1', { orderId: order.id, lines: [{ orderLineId: order.lines[0]!.id, qty: '7' }] })
    ).rejects.toThrow(/İade miktarları geçersiz/)

    const reason = await run<{ id: string }>('sales.save-return-reason.v1', { code: 'HASAR', name: 'Hasarlı teslim' })
    const draft = await run<Return>('sales.create-return.v1', {
      orderId: order.id,
      reasonId: reason.id,
      lines: [{ orderLineId: order.lines[0]!.id, qty: '4', condition: 'damaged' }],
    })
    expect(draft.status).toBe('draft')
    expect(draft.number).toMatch(/^IA-\d{4}-00001$/)
    // Taslak iade iade edilebilir miktarı düşürmez
    expect((await getOrder(order.id)).lines[0]!.qtyReturned).toBe('0')

    const confirmed = await run<Return>('sales.confirm-return.v1', { id: draft.id, version: draft.version })
    expect(confirmed.status).toBe('confirmed')
    expect((await getOrder(order.id)).lines[0]!.qtyReturned).toBe('4')

    // Kalan 2'den fazlası iade edilemez
    await expect(
      run('sales.create-return.v1', { orderId: order.id, lines: [{ orderLineId: order.lines[0]!.id, qty: '3' }] })
    ).rejects.toThrow(/İade miktarları geçersiz/)

    const db = new Database(harness.dbFile, { readonly: true })
    try {
      const row = db
        .prepare("SELECT payload FROM core_outbox WHERE event_name = 'sales.return-confirmed.v1'")
        .get() as { payload: string }
      expect(JSON.parse(row.payload)).toMatchObject({
        returnId: draft.id,
        orderId: order.id,
        refundMethod: 'credit_note',
        lines: [expect.objectContaining({ qty: '4', condition: 'damaged' })],
      })
    } finally {
      db.close()
    }
  })

  it('proforma numarası bir kez verilir; çıktı "mali belge değildir" der (iş kuralı 12)', async () => {
    const first = await run<{ proformaNo: string }>('sales.issue-proforma.v1', { kind: 'order', id: order.id })
    expect(first.proformaNo).toMatch(/^PF-\d{4}-00001$/)
    const again = await run<{ proformaNo: string }>('sales.issue-proforma.v1', { kind: 'order', id: order.id })
    expect(again.proformaNo).toBe(first.proformaNo)
    expect((await getOrder(order.id)).proformaNo).toBe(first.proformaNo)

    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const page = await client.get(`/sales/orders/${order.id}/proforma`)
    expect(page.status).toBe(200)
    expect(page.text).toContain(first.proformaNo)
    expect(page.text).toContain('Mali belge değildir')
  })

  it('raporlar: satış özeti, yaşlandırma, sevk bekleyen ve faturalanmamış sevkiyat', async () => {
    const day = new Date().toISOString().slice(0, 10)
    const summary = await q<{ rows: Array<{ orderCount: number }>; totals: { orderCount: number } }>(
      'sales.report-summary.v1',
      { from: `${day.slice(0, 8)}01`, to: day, groupBy: 'customer' }
    )
    expect(summary.totals.orderCount).toBe(1)
    const aging = await q<{ rows: Array<{ orderId: string; bucket: string }> }>('sales.report-order-aging.v1', {})
    expect(aging.rows).toEqual([expect.objectContaining({ orderId: order.id, bucket: '0-7' })])
    const pending = await q<{ rows: Array<{ qtyOpen: string }> }>('sales.report-pending-deliveries.v1', {})
    expect(pending.rows.map((r) => r.qtyOpen)).toEqual(['4'])
    const uninvoiced = await q<{ rows: Array<{ qtyOpen: string }> }>('sales.report-uninvoiced-deliveries.v1', {})
    expect(uninvoiced.rows.map((r) => r.qtyOpen)).toEqual(['6'])
  })

  it('ekranlar: iade listesi ve kaydı, sipariş düğmeleri, raporlar, çalışma alanı, iade nedenleri', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const pages: Array<[string, string]> = [
      ['/sales/workspace', 'Satış yönetimi'],
      ['/sales/returns', 'IA-'],
      [`/sales/returns/new?orderId=${order.id}`, 'İade edilebilir'],
      [`/sales/orders/${order.id}`, 'İade oluştur'],
      ['/sales/reports/summary', 'Satış özeti'],
      ['/sales/reports/order-aging', 'Açık sipariş yaşlandırma'],
      ['/sales/reports/pending-deliveries', 'Sevk bekleyen siparişler'],
      ['/sales/reports/uninvoiced-deliveries', 'Faturalanmamış sevkiyatlar'],
      ['/sales/return-reasons', 'İade nedenleri'],
    ]
    for (const [path, text] of pages) {
      const page = await client.get(path)
      expect(page.status, path).toBe(200)
      expect(page.text, path).toContain(text)
      expect(page.text, path).not.toContain('@!component')
    }

    // Formdan iade: kalan 2 adetten 3'ü istenince satır hatası, 2 ile taslak açılır
    const lineId = order.lines[0]!.id
    const over = await client.post('/sales/returns', {
      orderId: order.id,
      [`qty_${lineId}`]: '3',
      refundMethod: 'credit_note',
    })
    expect(over.status).toBe(422)
    expect(over.text).toContain('en çok 2 iade edilebilir')
    const ok = await client.post('/sales/returns', {
      orderId: order.id,
      [`qty_${lineId}`]: '2',
      refundMethod: 'replacement',
    })
    expect(ok.status).toBe(303)
    const show = await client.get(ok.headers.get('location')!)
    expect(show.text).toContain('İade taslağı açıldı')
    expect(show.text).toContain('Onayla')

    // Proforma düğmesi numara verip çıktıya götürür
    const fresh = await getOrder(order.id)
    const pf = await client.post(`/sales/orders/${order.id}/actions/proforma`, { version: String(fresh.version) })
    expect(pf.status).toBe(303)
    expect(pf.headers.get('location')).toContain(`/sales/orders/${order.id}/proforma`)
  })
})
