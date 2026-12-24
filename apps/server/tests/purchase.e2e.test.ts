/**
 * purchase modülü, birinci dilim (Modül Kitapçığı 15): tedarikçi fiyatı ve varsayılan fiyat sırası
 * (iş kuralı 1, kabul 1), satın alma siparişi durum makinesi (15.5), onay motoru (iş kuralı 2),
 * bloke tedarikçi (iş kuralı 9, kabul 6), kayıt kuralı "kendi siparişleri" ve ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const VKN = ['1234567808', '1234578925', '1234590042']

interface Line {
  id: string
  qtyOrdered: string
  unitPrice: string
  priceSource: string
  supplierProductCode: string
  subtotal: string
  tax: string
  total: string
}
interface Order {
  id: string
  number: string
  status: string
  version: number
  buyerUserId: string | null
  receiptStatus: string
  approvalRequestId: string | null
  totals: { subtotal: string; tax: string; total: string; totalLocal: string }
  lines: Line[]
}

describe('Satın alma · tedarikçi fiyatı ve sipariş', () => {
  let harness: HttpHarness
  let companyId: string
  let variantId: string
  let supplier: string
  let other: string
  let blocked: string
  let adminId: string
  let buyerId: string

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const order = (supplierId: string, lines: unknown[], over: Record<string, unknown> = {}, as?: string) =>
    run<Order>('purchase.create-order.v1', { supplierId, orderDate: '2026-06-01', lines, ...over }, as)
  const get = (id: string) => q<Order>('purchase.get-order.v1', { id })
  const confirm = (o: Order, as?: string) => run<Order>('purchase.confirm-order.v1', { id: o.id, version: o.version }, as)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'purchase'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    adminId = (await q<Array<{ id: string; email: string }>>('base.list-users.v1', {})).find(
      (u) => u.email === ADMIN.email
    )!.id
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
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'HAM-01',
      name: 'Hammadde',
      type: 'stockable',
      uomCode: 'C62',
      taxGroupId: group.id,
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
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
    supplier = await partner('Tedarik Metal A.Ş.', VKN[0]!)
    other = await partner('Diğer Tedarik Ltd.', VKN[1]!)
    blocked = await partner('Bloke Tedarik A.Ş.', VKN[2]!)
    await run('contacts.set-partner-risk-status.v1', { id: blocked, status: 'blocked', reason: 'Kalite sorunu' })
    const role = await run<{ id: string }>('base.create-role.v1', {
      name: 'Satın alma uzmanı',
      permissions: [
        'purchase.order.read',
        'purchase.order.create',
        'purchase.order.update',
        'purchase.order.confirm',
        'contacts.partner.read',
        'product.product.read',
        'base.approval.read',
      ],
    })
    buyerId = (
      await run<{ id: string }>('base.create-user.v1', {
        name: 'Satın Alma Uzmanı',
        email: 'alici@acme.test',
        password: 'Katalog-Sifre-26X',
        roleIds: [role.id],
      })
    ).id
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('tedarikçi fiyatı, sözleşme fiyatı ve son alış fiyatı sırası doğru uygulanır (kabul 1)', async () => {
    // Fiyat yokken satır fiyatsız açılamaz.
    await expect(order(supplier, [{ variantId, qty: '10' }])).rejects.toThrow(/Geçersiz girdi/)
    // Elle fiyatlı ilk sipariş onaylanınca "son alış fiyatı" olur.
    const first = await confirm(await order(supplier, [{ variantId, qty: '10', unitPrice: '9,50' }]))
    expect(first.status).toBe('confirmed')
    expect(first.lines[0]).toMatchObject({ unitPrice: '9.5000', priceSource: 'manual' })
    const last = await order(supplier, [{ variantId, qty: '10' }])
    expect(last.lines[0]).toMatchObject({ unitPrice: '9.5000', priceSource: 'last_purchase' })
    // Tedarikçi fiyatı son alış fiyatından önce gelir; kademe ve tercih dikkate alınır.
    await run('purchase.create-supplier-price.v1', {
      supplierId: supplier,
      variantId,
      supplierProductCode: 'TM-778',
      unitPrice: '10',
      currencyCode: 'TRY',
    })
    await run('purchase.create-supplier-price.v1', {
      supplierId: supplier,
      variantId,
      minQty: '100',
      unitPrice: '9',
      currencyCode: 'TRY',
    })
    await run('purchase.create-supplier-price.v1', {
      supplierId: supplier,
      variantId,
      unitPrice: '8',
      currencyCode: 'TRY',
      validFrom: '2025-01-01',
      validTo: '2025-12-31',
    })
    const small = await order(supplier, [{ variantId, qty: '10' }])
    expect(small.lines[0]).toMatchObject({ unitPrice: '10.0000', priceSource: 'supplier_price', supplierProductCode: 'TM-778' })
    const big = await order(supplier, [{ variantId, qty: '150' }])
    expect(big.lines[0]).toMatchObject({ unitPrice: '9.0000', priceSource: 'supplier_price' })
    const resolved = await q<{ found: boolean; unitPrice: string; source: string }>('purchase.get-supplier-price.v1', {
      supplierId: supplier,
      variantId,
      qty: '150',
      date: '2026-06-01',
    })
    expect(resolved).toMatchObject({ found: true, unitPrice: '9.0000', source: 'supplier_price' })
    // Tutar: 10 × 10 = 100, %20 KDV
    expect(small.totals).toMatchObject({ subtotal: '100.00', tax: '20.00', total: '120.00' })
  })

  it('bloke tedarikçiye sipariş onaylanamaz (iş kuralı 9, kabul 6)', async () => {
    const o = await order(blocked, [{ variantId, qty: '1', unitPrice: '5' }])
    await expect(confirm(o)).rejects.toThrow(/Bloke/)
    expect((await get(o.id)).status).toBe('draft')
  })

  it('onay kuralı varsa sipariş onaya düşer; onay ve ret işlenir (15.5)', async () => {
    await run('base.create-approval-rule.v1', {
      name: 'Satın alma 1000 TL üstü',
      documentType: 'purchase.order',
      priority: 10,
      minAmount: '1000',
      currency: 'TRY',
      steps: [{ approverType: 'user', approverId: adminId }],
    })
    const pending = await confirm(await order(other, [{ variantId, qty: '100', unitPrice: '50' }], {}, buyerId), buyerId)
    expect(pending.status).toBe('pending_approval')
    expect(pending.approvalRequestId).toBeTruthy()
    await run('base.approve-request.v1', { id: pending.approvalRequestId }, adminId)
    await harness.drainOutbox()
    expect((await get(pending.id)).status).toBe('confirmed')

    const rejected = await confirm(await order(other, [{ variantId, qty: '100', unitPrice: '50' }], {}, buyerId), buyerId)
    await run('base.reject-request.v1', { id: rejected.approvalRequestId, comment: 'Bütçe yok' }, adminId)
    await harness.drainOutbox()
    const back = await get(rejected.id)
    expect(back.status).toBe('draft')
    expect(back.approvalRequestId).toBeNull()
  })

  it('iptal, kapatma, silme ve kayıt kuralı "kendi siparişleri"', async () => {
    const mine = await order(other, [{ variantId, qty: '1', unitPrice: '5' }], {}, buyerId)
    expect(mine.buyerUserId).toBe(buyerId)
    const theirs = await order(other, [{ variantId, qty: '1', unitPrice: '5' }], { buyerUserId: adminId })
    const visible = await q<Order[]>('purchase.list-orders.v1', {}, buyerId)
    expect(visible.some((o) => o.id === mine.id)).toBe(true)
    expect(visible.some((o) => o.id === theirs.id)).toBe(false)
    await expect(q('purchase.get-order.v1', { id: theirs.id }, buyerId)).rejects.toThrow(/başka bir alıcıya/)

    const confirmed = await confirm(await order(other, [{ variantId, qty: '1', unitPrice: '5' }]))
    const cancelled = await run<Order>('purchase.cancel-order.v1', {
      id: confirmed.id,
      version: confirmed.version,
      reason: 'Tedarikçi teslim edemiyor',
    })
    expect(cancelled.status).toBe('cancelled')
    // Onaylanmış siparişin izi silinmez; onaylanmadan iptal edilen silinir.
    await expect(run('purchase.delete-order.v1', { id: cancelled.id })).rejects.toThrow(/silinemez/)
    const never = await order(other, [{ variantId, qty: '1', unitPrice: '5' }])
    await run('purchase.cancel-order.v1', { id: never.id, version: never.version, reason: 'Vazgeçildi' })
    await run('purchase.delete-order.v1', { id: never.id })
    await expect(get(never.id)).rejects.toThrow(/bulunamadı/)

    const toClose = await confirm(await order(other, [{ variantId, qty: '1', unitPrice: '5' }]))
    const closed = await run<Order>('purchase.close-order.v1', { id: toClose.id, version: toClose.version })
    expect(closed.status).toBe('done')
    await expect(run('purchase.delete-order.v1', { id: closed.id })).rejects.toThrow(/taslak veya iptal/)

    const open = await q<{ qty: string; orderCount: number }>('purchase.get-open-purchase-qty.v1', { variantId })
    expect(Number(open.qty)).toBeGreaterThan(0)
  })

  it('ekranlar: liste, sipariş kaydı, tedarikçi fiyatları ve parametreler', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const created = await client.request('POST', '/purchase/orders', {
      form: { _csrf: client.csrfToken, supplierId: supplier, orderDate: '2026-06-02' },
    })
    expect(created.status).toBe(303)
    const location = created.headers.get('location')!
    const id = /\/purchase\/orders\/([^/?]+)/.exec(location)![1]!
    const doc = await get(id)
    const added = await client.request('POST', `/purchase/orders/${id}/lines`, {
      form: { _csrf: client.csrfToken, variantId, qty: '12' },
    })
    expect(added.status).toBe(303)
    const page = await client.request('GET', `/purchase/orders/${id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain(doc.number)
    expect(page.text).toContain('Tedarikçi fiyatı')
    expect(page.text).toContain('Onayla')
    expect(page.text).not.toContain('@!component')
    const confirmed = await client.request('POST', `/purchase/orders/${id}/actions/confirm`, {
      form: { _csrf: client.csrfToken, version: String((await get(id)).version) },
    })
    expect(confirmed.status).toBe(303)
    expect((await get(id)).status).toBe('confirmed')
    for (const path of ['/purchase/workspace', '/purchase/orders', '/purchase/supplier-prices', '/purchase/supplier-prices/new', '/purchase/settings']) {
      const res = await client.request('GET', path)
      expect(res.status, path).toBe(200)
      expect(res.text, path).not.toContain('@!component')
    }
    const csv = await client.request('GET', '/purchase/orders/export')
    expect(csv.status).toBe(200)
    expect(csv.text).toContain('Sipariş no')
    const settings = await client.request('POST', '/purchase/settings', {
      form: { _csrf: client.csrfToken, version: '0', receiptTolerance: '5', priceTolerancePercent: '2', defaultBillPolicy: 'received', reorderTarget: 'requisition', rfqMinSuppliers: '3', receiptOnConfirm: 'true' },
    })
    expect(settings.status).toBe(303)
    expect(await q('purchase.get-settings.v1', {})).toMatchObject({ receiptTolerance: '5', priceTolerancePercent: '2', rfqMinSuppliers: 3 })
  })

  it('stock kurulu değilken elle mal kabulü: kısmi, tolerans ve tamamlanma; iade ekranı (iş kuralları 5, 8)', async () => {
    const s = await q<Record<string, unknown>>('purchase.get-settings.v1', {})
    await run('purchase.update-settings.v1', { ...s, receiptTolerance: '5' })
    const o = await confirm(await order(supplier, [{ variantId, qty: '10', unitPrice: '10' }]))
    const lineId = o.lines[0]!.id
    const receive = async (q: string) =>
      run('purchase.record-manual-receipt.v1', { id: o.id, version: (await get(o.id)).version, documentNo: `IRS-${q}`, lines: [{ lineId, qty: q }] })
    await receive('6')
    let after = await get(o.id)
    expect(after.receiptStatus).toBe('partial')
    expect(after.status).toBe('confirmed')
    await expect(receive('5')).rejects.toThrow(/tolerans/)
    await receive('4,5')
    after = await get(o.id)
    expect(after.receiptStatus).toBe('full')
    expect(after.status).toBe('done')

    const draft = await run<{ id: string; version: number; status: string }>('purchase.create-return.v1', {
      orderId: o.id,
      reason: 'Hatalı ürün',
      lines: [{ orderLineId: lineId, qty: '2' }],
    })
    const ret = await run<{ status: string; transferNo: string }>('purchase.confirm-return.v1', { id: draft.id, version: draft.version })
    expect(ret).toMatchObject({ status: 'confirmed', transferNo: '' })

    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    for (const path of [`/purchase/orders/${o.id}`, '/purchase/returns', `/purchase/returns/${draft.id}`, `/purchase/returns/new?orderId=${o.id}`]) {
      const res = await client.request('GET', path)
      expect(res.status, path).toBe(200)
      expect(res.text, path).not.toContain('@!component')
    }
    expect((await client.request('GET', `/purchase/orders/${o.id}`)).text).toContain('IRS-6')
  })
})
