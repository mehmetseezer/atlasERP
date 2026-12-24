/**
 * sales modülü, ikinci dilim (Modül Kitapçığı sales): kredi kontrolü ve bloke kaldırma (kabul 3),
 * iskonto üst sınırı ve onay akışı (iş kuralı 3), stock ve finance olaylarıyla sevk ve fatura
 * takibi (kabul 4, 5, 6), stock kurulu değilken sevk edilmiş sayma ayarı ve ekranlar.
 *
 * stock ve finance henüz yazılmadı: olayları gerçek inbox ve transaction yolundan, satışın
 * beklediği biçimde teslim edilir (harness.deliverEvent).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const VKN = ['1234567808', '1234578925', '1234590042']

interface Line {
  id: string
  qty: string
  qtyDelivered: string
  qtyInvoiced: string
  qtyToInvoice: string
}
interface Order {
  id: string
  number: string
  status: string
  version: number
  deliveryStatus: string
  invoiceStatus: string
  holdReason: string
  creditCheckResult: string
  creditTotal: string
  approvalRequestId: string | null
  approvalReason: string
  totals: { total: string; totalLocal: string }
  lines: Line[]
  moves: Array<{ kind: string; sourceNo: string; qty: string; cancelled: boolean }>
}

describe('Satış · kredi, onay, sevk ve fatura', () => {
  let harness: HttpHarness
  let companyId: string
  let variantId: string
  let creditCustomer: string
  let plain: string
  let discountCustomer: string
  let adminId: string
  let managerId: string

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const order = (customerId: string, lines: unknown[], over: Record<string, unknown> = {}) =>
    run<Order>('sales.create-order.v1', { customerId, documentDate: '2026-06-01', lines, ...over })
  const get = (id: string) => q<Order>('sales.get-order.v1', { id })
  const confirm = (o: Order, as?: string) => run<Order>('sales.confirm-order.v1', { id: o.id, version: o.version }, as)
  let seq = 0
  const event = (name: string, payload: unknown, eventId = `01EVT${String(++seq).padStart(21, '0')}`) =>
    harness.deliverEvent(name, payload, companyId, eventId)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    adminId = (await q<Array<{ id: string; email: string }>>('base.list-users.v1', {})).find(
      (u) => u.email === ADMIN.email
    )!.id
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
      (t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase' && t.rate.numerator * 5 === t.rate.denominator
    )!
    const group = await run<{ id: string }>('product.create-tax-group.v1', {
      code: 'KDV20',
      name: 'KDV %20',
      saleTaxIds: [vat20.id],
      purchaseTaxIds: [vat20.id],
    })
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'SU-05',
      name: 'Su 0,5 L',
      type: 'stockable',
      uomCode: 'C62',
      taxGroupId: group.id,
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
    const partner = async (name: string, taxNumber: string) =>
      (
        await run<{ id: string }>('contacts.create-partner.v1', {
          kind: 'company',
          name,
          countryCode: 'TR',
          taxNumber,
          taxOfficeId,
          roles: ['customer'],
        })
      ).id
    creditCustomer = await partner('Kredili Ticaret A.Ş.', VKN[0]!)
    plain = await partner('Delta Gıda A.Ş.', VKN[1]!)
    discountCustomer = await partner('İskontolu Market A.Ş.', VKN[2]!)
    await run('contacts.set-partner-credit-limit.v1', { id: creditCustomer, creditLimit: '400000', currency: 'TRY' })
    await run('sales.save-customer-terms.v1', { customerId: discountCustomer, maxDiscount: '10' })
    // Onaylamak için base.approval.read da gerekir (RequestApproval erişimi).
    const role = await run<{ id: string }>('base.create-role.v1', {
      name: 'Satış müdürü',
      permissions: [
        'sales.order.read',
        'sales.order.read-all',
        'sales.order.create',
        'sales.order.update',
        'sales.order.confirm',
        'contacts.partner.read',
        'product.product.read',
        'product.pricelist.read',
        'base.approval.read',
      ],
    })
    managerId = (
      await run<{ id: string }>('base.create-user.v1', {
        name: 'Satış Müdürü',
        email: 'mudur@acme.test',
        password: 'Katalog-Sifre-26X',
        roleIds: [role.id],
      })
    ).id
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('limit 400.000, açık sipariş 287.400 iken 120.000 sipariş bloke olur; yetkili kaldırınca onaylanır (kabul 3)', async () => {
    // KDV dahil 287.400,00 TL açık (onaylı, faturalanmamış) sipariş
    const open = await order(creditCustomer, [{ variantId, qty: '1', unitPrice: '239500' }])
    expect(open.totals.totalLocal).toBe('287400.00')
    const confirmed = await confirm(open)
    expect(confirmed.status).toBe('confirmed')
    expect(confirmed.creditCheckResult).toBe('ok')
    const exposure = await q<{ amount: string; orderCount: number }>('sales.get-open-order-exposure.v1', {
      customerId: creditCustomer,
    })
    expect(exposure).toMatchObject({ amount: '287400.00', orderCount: 1 })

    const next = await order(creditCustomer, [{ variantId, qty: '1', unitPrice: '100000' }])
    expect(next.totals.totalLocal).toBe('120000.00')
    const held = await confirm(next)
    expect(held.status).toBe('on_hold')
    expect(held.creditCheckResult).toBe('hold')
    expect(held.creditTotal).toBe('407400.00')
    expect(held.holdReason).toContain('7.400,00 TL')
    // Bloke sipariş açık risk sayılmaz; yalnızca yetkili kaldırabilir.
    await expect(
      run('sales.release-order-hold.v1', { id: held.id, version: held.version, note: 'Teminat alındı' }, managerId)
    ).rejects.toThrow(/yetki|izin/i)
    const released = await run<Order>('sales.release-order-hold.v1', {
      id: held.id,
      version: held.version,
      note: 'Teminat mektubu alındı',
    })
    expect(released.status).toBe('confirmed')
    expect(released.creditCheckResult).toBe('released')
    expect(released.holdReason).toBe('')
  })

  it('kredi kontrolü "uyar" ayarında sipariş onaylanır, sonuç uyarı olarak kalır', async () => {
    const s = await q<Record<string, unknown> & { version: number }>('sales.get-settings.v1', {})
    await run('sales.update-settings.v1', { ...s, creditCheck: 'warn' })
    const o = await confirm(await order(creditCustomer, [{ variantId, qty: '1', unitPrice: '100' }]))
    expect(o.status).toBe('confirmed')
    expect(o.creditCheckResult).toBe('warn')
    const after = await q<Record<string, unknown> & { version: number }>('sales.get-settings.v1', {})
    await run('sales.update-settings.v1', { ...after, creditCheck: 'block' })
  })

  it('iskonto üst sınırı aşılınca kural yoksa onaylanmaz; kural varsa onaya düşer, onay ve ret işlenir (iş kuralı 3)', async () => {
    const discounted = () => order(discountCustomer, [{ variantId, qty: '10', discount1: '10', discount2: '5' }])
    // Kural yokken: açık hata
    await expect(confirm(await discounted(), managerId)).rejects.toThrow(/üst sınırını \(%10\) aşıyor/)
    // Sınır içinde iskonto onaya düşmez
    const within = await confirm(await order(discountCustomer, [{ variantId, qty: '1', discount1: '10' }]), managerId)
    expect(within.status).toBe('confirmed')

    await run('base.create-approval-rule.v1', {
      name: 'Satış iskontosu',
      documentType: 'sales.order-discount',
      priority: 10,
      steps: [{ approverType: 'user', approverId: adminId }],
    })
    const pending = await confirm(await discounted(), managerId)
    expect(pending.status).toBe('pending_approval')
    expect(pending.approvalRequestId).toBeTruthy()
    expect(pending.approvalReason).toContain('%10')
    await run('base.approve-request.v1', { id: pending.approvalRequestId }, adminId)
    await harness.drainOutbox()
    expect((await get(pending.id)).status).toBe('confirmed')

    const rejected = await confirm(await discounted(), managerId)
    await run('base.reject-request.v1', { id: rejected.approvalRequestId, comment: 'İskonto çok yüksek' }, adminId)
    await harness.drainOutbox()
    const back = await get(rejected.id)
    expect(back.status).toBe('draft')
    expect(back.approvalRequestId).toBeNull()
  })

  it('6 adet sevk kısmi olur; aynı olay ve aynı belge tekrar gelince miktar değişmez; fatura postlanınca 6 faturalanır (kabul 4, 5)', async () => {
    const o = await confirm(await order(plain, [{ variantId, qty: '10' }], { invoicePolicy: 'delivered' }))
    expect(o.invoiceStatus).toBe('none')
    const lineId = o.lines[0]!.id
    const delivery = {
      transferId: '01DLV00000000000000000001A',
      transferNo: 'SV-2026-00001',
      warehouseId: '01WH0000000000000000000000',
      doneDate: '2026-12-19',
      sourceType: 'sales.order',
      sourceId: o.id,
      lines: [{ lineId: 'L1', sourceLineId: lineId, variantId: '01VAR000000000000000000000', qty: '6', uomCode: 'C62', lots: [] }],
    }
    expect(await event('stock.delivery-done.v1', delivery, '01EVTDELIVERY0000000000001')).toEqual(['delivered'])
    // Aynı olay (inbox) ve aynı belge yeni olay kimliğiyle (kaynak belge × satır) tekrar gelir
    expect(await event('stock.delivery-done.v1', delivery, '01EVTDELIVERY0000000000001')).toEqual(['duplicate'])
    await event('stock.delivery-done.v1', delivery)
    let now = await get(o.id)
    expect(now.deliveryStatus).toBe('partial')
    expect(now.lines[0]).toMatchObject({ qtyDelivered: '6', qtyToInvoice: '6' })
    expect(now.invoiceStatus).toBe('to_invoice')

    const invoice = {
      invoiceId: '01INV00000000000000000001A',
      invoiceNo: 'FT-2026-00001',
      lines: [{ sourceType: 'sales.order', sourceId: o.id, sourceLineId: lineId, qty: '6' }],
    }
    await event('finance.invoice-posted.v1', invoice)
    now = await get(o.id)
    expect(now.lines[0]).toMatchObject({ qtyInvoiced: '6', qtyToInvoice: '0' })
    expect(now.invoiceStatus).toBe('partial')

    // Kabul 6: sevki başlamış sipariş iptal edilemez; hata engel olan sevk belgesini söyler.
    await expect(run('sales.cancel-order.v1', { id: o.id, version: now.version, reason: 'Vazgeçildi' })).rejects.toThrow(/SV-2026-00001/)

    // Fatura iptali faturalanan miktarı geri alır
    await event('finance.invoice-cancelled.v1', { invoiceId: invoice.invoiceId, invoiceNo: invoice.invoiceNo })
    now = await get(o.id)
    expect(now.lines[0]!.qtyInvoiced).toBe('0')
    expect(now.moves.find((m) => m.kind === 'invoice')!.cancelled).toBe(true)

    // Kalan 4 sevk ve 10 fatura: sipariş tamamlanır
    await event('stock.delivery-done.v1', {
      ...delivery,
      transferId: '01DLV00000000000000000002B',
      transferNo: 'SV-2026-00002',
      warehouseId: '01WH0000000000000000000000',
      doneDate: '2026-12-19',
      lines: [{ lineId: 'L1', sourceLineId: lineId, variantId: '01VAR000000000000000000000', qty: '4', uomCode: 'C62', lots: [] }],
    })
    await event('finance.invoice-posted.v1', {
      invoiceId: '01INV00000000000000000002B',
      invoiceNo: 'FT-2026-00002',
      lines: [{ sourceType: 'sales.order', sourceId: o.id, sourceLineId: lineId, qty: '10' }],
    })
    now = await get(o.id)
    expect(now).toMatchObject({ status: 'done', deliveryStatus: 'full', invoiceStatus: 'full' })
  })

  it('sevk toleransı aşılırsa olay reddedilir; tolerans içindeki fazla kabul edilir (iş kuralı 7)', async () => {
    const o = await confirm(await order(plain, [{ variantId, qty: '10' }]))
    const base = { sourceType: 'sales.order', sourceId: o.id }
    await expect(
      event('stock.delivery-done.v1', {
        ...base,
        transferId: '01DLV00000000000000000003C',
        transferNo: 'SV-2026-00003',
        warehouseId: '01WH0000000000000000000000',
        doneDate: '2026-12-19',
        lines: [{ lineId: 'L1', sourceLineId: o.lines[0]!.id, variantId: '01VAR000000000000000000000', qty: '11', uomCode: 'C62', lots: [] }],
      })
    ).rejects.toThrow(/toleransı/)
    const s = await q<Record<string, unknown> & { version: number }>('sales.get-settings.v1', {})
    await run('sales.update-settings.v1', { ...s, deliveryTolerance: '10' })
    await event('stock.delivery-done.v1', {
      ...base,
      transferId: '01DLV00000000000000000003C',
      transferNo: 'SV-2026-00003',
      warehouseId: '01WH0000000000000000000000',
      doneDate: '2026-12-19',
      lines: [{ lineId: 'L1', sourceLineId: o.lines[0]!.id, variantId: '01VAR000000000000000000000', qty: '11', uomCode: 'C62', lots: [] }],
    })
    const now = await get(o.id)
    expect(now.lines[0]!.qtyDelivered).toBe('11')
    expect(now.deliveryStatus).toBe('full')
  })

  it('ekranlar: bloke bandı ve "Bloke kaldır", sevk ve fatura belgeleri', async () => {
    const held = await confirm(await order(creditCustomer, [{ variantId, qty: '1', unitPrice: '500000' }]))
    expect(held.status).toBe('on_hold')
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const page = await client.request('GET', `/sales/orders/${held.id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Bloke kaldır')
    expect(page.text).toContain('Kredi limiti')
    expect(page.text).not.toContain('@!component')
    const release = await client.request('POST', `/sales/orders/${held.id}/actions/release`, {
      form: { _csrf: client.csrfToken, version: String(held.version), note: 'Genel müdür onayı' },
    })
    expect(release.status).toBe(303)
    expect((await get(held.id)).status).toBe('confirmed')

    const delivered = (await q<Order[]>('sales.list-orders.v1', { status: 'done' }))[0]!
    const done = await client.request('GET', `/sales/orders/${delivered.id}`)
    expect(done.text).toContain('Sevk ve fatura belgeleri')
    expect(done.text).toMatch(/SV-2026-0000\d/)
  })

  it('stock kurulu değilken ayar açıksa onaylanan sipariş sevk edilmiş sayılır ve tamamlanır', async () => {
    const s = await q<Record<string, unknown> & { version: number }>('sales.get-settings.v1', {})
    await run('sales.update-settings.v1', { ...s, deliverWithoutStock: true })
    const o = await confirm(await order(plain, [{ variantId, qty: '3' }]))
    expect(o).toMatchObject({ status: 'done', deliveryStatus: 'full' })
    expect(o.lines[0]!.qtyDelivered).toBe('3')
  })
})
