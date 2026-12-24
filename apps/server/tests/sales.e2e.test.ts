/**
 * sales modülü, birinci dilim (Modül Kitapçığı sales): fiyat bulma (kabul 1), zincir iskonto ve
 * yuvarlama (kabul 2), vergi profili, teklif → sipariş (opsiyonel satırlar), sipariş onayı stock
 * kurulu değilken (kabul 7), iptal ve kapatma, "kendi kayıtları" kuralı (kabul 8) ve ekranlar.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const VKN = ['1234567808', '1234578925', '1234590042']

interface Line {
  id: string
  type: string
  qty: string
  unitPrice: string
  listPrice: string | null
  discountPercent: string
  taxRate: string
  exemptionCode: string
  withholdingCode: string
  gross: string
  discount: string
  subtotal: string
  tax: string
  withholding: string
  total: string
  isOptional: boolean
}
interface Doc {
  id: string
  number: string
  status: string
  version: number
  currencyCode: string
  salesRepUserId: string | null
  orderId?: string | null
  quotationId?: string | null
  invoiceStatus?: string
  deliveryStatus?: string
  totals: { subtotal: string; discount: string; tax: string; withholding: string; total: string; totalLocal: string }
  lines: Line[]
}

describe('Satış · teklif ve sipariş', () => {
  let harness: HttpHarness
  let companyId: string
  let variantId: string
  let serviceVariantId: string
  let customerList: string
  let plain: string
  let special: string
  let foreign: string
  let repA: string
  let repB: string
  let repCustomer: string
  let lostReasonId: string

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales'] })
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
      (t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase' && t.rate.numerator * 5 === t.rate.denominator
    )!
    const withholding = (await q<Array<{ code: string }>>('base.list-withholding-types.v1', {}))[0]!
    const group = await run<{ id: string }>('product.create-tax-group.v1', {
      code: 'KDV20',
      name: 'KDV %20',
      saleTaxIds: [vat20.id],
      purchaseTaxIds: [vat20.id],
      withholdingCode: withholding.code,
    })
    const product = async (code: string, type: string) => {
      const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>(
        'product.create-product.v1',
        {
          code,
          name: code === 'SU-05' ? 'Su 0,5 L' : 'Kurulum hizmeti',
          type,
          uomCode: 'C62',
          taxGroupId: group.id,
        }
      )
      await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
      return p.variants[0]!.id
    }
    variantId = await product('SU-05', 'stockable')
    serviceVariantId = await product('KURULUM', 'service')
    // Varsayılan liste 100,00; müşteri listesi 80,00 ve 10 adet üstü 70,00 (kabul 1).
    const def = await run<{ id: string }>('product.create-pricelist.v1', {
      code: 'GENEL',
      name: 'Genel',
      currencyCode: 'TRY',
      isDefault: true,
      priority: 50,
    })
    await run('product.save-pricelist-item.v1', { pricelistId: def.id, appliesTo: 'all', price: '100' })
    customerList = (
      await run<{ id: string }>('product.create-pricelist.v1', {
        code: 'BAYI',
        name: 'Bayi',
        currencyCode: 'TRY',
        priority: 90,
      })
    ).id
    await run('product.save-pricelist-item.v1', { pricelistId: customerList, appliesTo: 'all', price: '80' })
    await run('product.save-pricelist-item.v1', {
      pricelistId: customerList,
      appliesTo: 'all',
      price: '70',
      minQty: '10',
    })
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    const partner = async (name: string, taxNumber: string, over: Record<string, unknown> = {}) =>
      (
        await run<{ id: string }>('contacts.create-partner.v1', {
          kind: 'company',
          name,
          countryCode: 'TR',
          taxNumber,
          taxOfficeId,
          roles: ['customer'],
          ...over,
        })
      ).id
    plain = await partner('Delta Gıda A.Ş.', VKN[0]!)
    special = await partner('Bayi Ticaret A.Ş.', VKN[1]!, { isDesignatedBuyer: true })
    foreign = (
      await run<{ id: string }>('contacts.create-partner.v1', {
        kind: 'company',
        name: 'Export GmbH',
        countryCode: 'DE',
        foreignTaxId: 'DE123456789',
        roles: ['customer'],
      })
    ).id
    await run('sales.save-customer-terms.v1', { customerId: special, pricelistId: customerList })
    // Satış temsilcileri: tüm kayıtları görme izni yok (kabul 8).
    const perms = [
      'sales.order.read',
      'sales.order.create',
      'sales.order.update',
      'sales.quotation.read',
      'contacts.partner.read',
      'product.product.read',
      'product.pricelist.read',
    ]
    const role = await run<{ id: string }>('base.create-role.v1', { name: 'Satış temsilcisi', permissions: perms })
    const user = async (name: string, email: string) =>
      (
        await run<{ id: string }>('base.create-user.v1', {
          name,
          email,
          password: 'Katalog-Sifre-26X',
          roleIds: [role.id],
        })
      ).id
    repA = await user('Temsilci Bir', 'a@acme.test')
    repB = await user('Temsilci İki', 'b@acme.test')
    repCustomer = await partner('Temsilcili A.Ş.', VKN[2]!, { salesRepUserId: repA })
    lostReasonId = (await run<{ id: string }>('sales.save-lost-reason.v1', { code: 'FIYAT', name: 'Fiyat yüksek' })).id
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  const quotation = (customerId: string, lines: unknown[], over: Record<string, unknown> = {}) =>
    run<Doc>('sales.create-quotation.v1', {
      customerId,
      documentDate: '2026-06-01',
      validUntil: '2099-12-31',
      lines,
      ...over,
    })

  it('müşteriye özel liste varsayılanın önüne geçer; kademe miktara göre seçilir (kabul 1)', async () => {
    const own = await quotation(special, [
      { variantId, qty: '5' },
      { variantId, qty: '15' },
    ])
    expect(own.number).toMatch(/^Taslak /)
    expect(own.lines.map((l) => l.unitPrice)).toEqual(['80.0000', '70.0000'])
    const other = await quotation(plain, [{ variantId, qty: '5' }])
    expect(other.lines[0]).toMatchObject({ unitPrice: '100.0000', listPrice: '100.0000' })
  })

  it('%10 + %5 zincir iskonto %14,5; satır, KDV ve toplam kuruşa yuvarlanır (kabul 2)', async () => {
    const doc = await quotation(plain, [{ variantId, qty: '3', unitPrice: '100', discount1: '10', discount2: '5' }])
    expect(doc.lines[0]).toMatchObject({
      discountPercent: '14.5',
      gross: '300.00',
      discount: '43.50',
      subtotal: '256.50',
      tax: '51.30',
      total: '307.80',
    })
    expect(doc.totals).toMatchObject({ subtotal: '256.50', discount: '43.50', tax: '51.30', total: '307.80' })
  })

  it('vergi profili: yurt dışı müşteride KDV istisnası, belirlenmiş alıcıda tevkifat', async () => {
    const exp = await quotation(foreign, [{ variantId, qty: '1', unitPrice: '100' }], { currencyCode: 'TRY' })
    expect(exp.lines[0]).toMatchObject({ exemptionCode: '301', tax: '0.00', total: '100.00' })
    // KDV dahil 12.000 TL'yi (2026) aşmayan kısmi tevkifat uygulanmaz.
    const small = await quotation(special, [{ variantId, qty: '1', unitPrice: '80' }])
    expect(small.lines[0]).toMatchObject({ withholdingCode: '', withholding: '0.00', total: '96.00' })
    const wh = await quotation(special, [{ variantId, qty: '1', unitPrice: '80000' }])
    expect(wh.lines[0]!.withholdingCode).not.toBe('')
    expect(Number(wh.lines[0]!.withholding)).toBeGreaterThan(0)
    expect(Number(wh.totals.total)).toBeLessThan(96000)
  })

  it('izinsiz kullanıcı liste fiyatının altına birim fiyatla inemez, iskonto kullanır', async () => {
    await expect(
      run('sales.create-order.v1', { customerId: repCustomer, lines: [{ variantId, qty: '1', unitPrice: '50' }] }, repA)
    ).rejects.toThrow(/Geçersiz girdi/)
    const ok = await run<Doc>(
      'sales.create-order.v1',
      { customerId: repCustomer, lines: [{ variantId, qty: '1', discount1: '50' }] },
      repA
    )
    expect(ok.lines[0]).toMatchObject({ unitPrice: '100.0000', subtotal: '50.00' })
  })

  it('teklif gönderilir, opsiyonel satır seçilerek siparişe çevrilir', async () => {
    const doc = await quotation(plain, [
      { type: 'section', description: 'Ürünler' },
      { variantId, qty: '2' },
      { variantId: serviceVariantId, qty: '1', unitPrice: '500', isOptional: true },
      { variantId: serviceVariantId, qty: '1', unitPrice: '700', isOptional: true },
    ])
    // Opsiyonel satırlar teklif toplamına girmez.
    expect(doc.totals.subtotal).toBe('200.00')
    const sent = await run<Doc>('sales.send-quotation.v1', { id: doc.id, version: doc.version })
    expect(sent.status).toBe('sent')
    const chosen = doc.lines.find((l) => l.isOptional && l.unitPrice === '500.0000')!
    const result = await run<{ orderId: string; orderNumber: string }>('sales.confirm-quotation.v1', {
      id: doc.id,
      version: sent.version,
      optionalLineIds: [chosen.id],
    })
    expect(result.orderNumber).toMatch(/^Taslak /)
    const order = await q<Doc>('sales.get-order.v1', { id: result.orderId })
    expect(order).toMatchObject({ status: 'draft', quotationId: doc.id })
    expect(order.lines).toHaveLength(3)
    expect(order.totals.subtotal).toBe('700.00')
    const won = await q<Doc>('sales.get-quotation.v1', { id: doc.id })
    expect(won).toMatchObject({ status: 'won', orderId: result.orderId })
    await expect(run('sales.send-quotation.v1', { id: doc.id, version: won.version })).rejects.toThrow(/açık teklif/)
  })

  it('kaybedilen teklif kayıp nedeni ister; süresi dolan teklif expired görünür', async () => {
    const doc = await quotation(plain, [{ variantId, qty: '1' }])
    await expect(
      run('sales.mark-quotation-lost.v1', { id: doc.id, version: doc.version, reasonId: 'yok' })
    ).rejects.toThrow(/Geçersiz girdi/)
    const lost = await run<Doc>('sales.mark-quotation-lost.v1', {
      id: doc.id,
      version: doc.version,
      reasonId: lostReasonId,
      note: 'Rakip daha ucuz',
    })
    expect(lost.status).toBe('lost')
    const old = await quotation(plain, [{ variantId, qty: '1' }], {
      documentDate: '2020-01-01',
      validUntil: '2020-01-31',
    })
    expect(old.status).toBe('expired')
    const list = await q<Doc[]>('sales.list-quotations.v1', { status: 'expired' })
    expect(list.map((d) => d.id)).toContain(old.id)
  })

  it('stock kurulu değilken sipariş onaylanır, kapatılır; bloke müşteride onay reddedilir (kabul 7)', async () => {
    const order = await run<Doc>('sales.create-order.v1', { customerId: plain, lines: [{ variantId, qty: '10' }] })
    await expect(run('sales.close-order.v1', { id: order.id, version: order.version })).rejects.toThrow(/onaylı/)
    const confirmed = await run<Doc>('sales.confirm-order.v1', { id: order.id, version: order.version })
    expect(confirmed).toMatchObject({ status: 'confirmed', invoiceStatus: 'to_invoice', deliveryStatus: 'none' })
    await expect(
      run('sales.save-order-lines.v1', { id: order.id, version: confirmed.version, lines: [] })
    ).rejects.toThrow(/taslak/)
    const exposure = await q<{ amount: string; orderCount: number }>('sales.get-open-order-exposure.v1', {
      customerId: plain,
    })
    expect(exposure).toMatchObject({ amount: '1200.00', orderCount: 1 })
    const done = await run<Doc>('sales.close-order.v1', { id: order.id, version: confirmed.version })
    expect(done.status).toBe('done')

    await run('contacts.set-partner-risk-status.v1', { id: special, status: 'blocked', reason: 'Ödeme yok' })
    const blocked = await run<Doc>('sales.create-order.v1', { customerId: special, lines: [{ variantId, qty: '1' }] })
    await expect(run('sales.confirm-order.v1', { id: blocked.id, version: blocked.version })).rejects.toThrow(/Bloke/)
    const cancelled = await run<Doc>('sales.cancel-order.v1', {
      id: blocked.id,
      version: blocked.version,
      reason: 'Müşteri bloke',
    })
    expect(cancelled.status).toBe('cancelled')
    await run('sales.delete-order.v1', { id: blocked.id })
    await expect(q('sales.get-order.v1', { id: blocked.id })).rejects.toThrow(/bulunamadı/)
  })

  it('temsilci başka temsilcinin siparişini göremez (kabul 8)', async () => {
    const mine = await run<Doc>(
      'sales.create-order.v1',
      { customerId: repCustomer, lines: [{ variantId, qty: '1' }] },
      repA
    )
    expect(mine.salesRepUserId).toBe(repA)
    expect((await q<Doc[]>('sales.list-orders.v1', {}, repA)).map((d) => d.id)).toContain(mine.id)
    expect((await q<Doc[]>('sales.list-orders.v1', {}, repB)).map((d) => d.id)).not.toContain(mine.id)
    await expect(q('sales.get-order.v1', { id: mine.id }, repB)).rejects.toThrow(/yetkiniz yok/)
    // Tüm kayıtları görme izni olan yönetici görür.
    expect((await q<Doc[]>('sales.list-orders.v1', {})).map((d) => d.id)).toContain(mine.id)
  })

  it('cari birleştirme: açık belgesi olan kart birleştirilemez; kapanınca birleşir ve pasife alınır (contacts kabul 4)', async () => {
    const foreignPartner = async (name: string, taxId: string) =>
      (
        await run<{ id: string }>('contacts.create-partner.v1', {
          kind: 'company',
          name,
          countryCode: 'DE',
          foreignTaxId: taxId,
          roles: ['customer'],
        })
      ).id
    const keep = await foreignPartner('Nord Handel GmbH', 'DE811111111')
    const dup = await foreignPartner('Nord Handel GmbH (mükerrer)', 'DE822222222')
    const open = await quotation(dup, [{ variantId, qty: '1' }])
    await expect(run('contacts.merge-partners.v1', { keepId: keep, mergeId: dup })).rejects.toThrow(
      new RegExp(`açık satış belgeleri var: ${open.number}`)
    )
    // Satış belgesi olan cari silinemez (geçmiş belgeler kimliğini korur).
    await expect(run('contacts.delete-partner.v1', { id: plain })).rejects.toThrow(/satış belgeleri var/)
    await expect(run('contacts.merge-partners.v1', { keepId: dup, mergeId: dup })).rejects.toThrow(/Geçersiz girdi/)

    await run('sales.mark-quotation-lost.v1', { id: open.id, version: open.version, reasonId: lostReasonId })
    const kept = await run<{ id: string }>('contacts.merge-partners.v1', {
      keepId: keep,
      mergeId: dup,
      reason: 'Aynı firma iki kez açılmış',
    })
    expect(kept.id).toBe(keep)
    const merged = await q<{ isActive: boolean; mergedIntoId: string | null }>('contacts.get-partner.v1', { id: dup })
    expect(merged).toMatchObject({ isActive: false, mergedIntoId: keep })
    // Geçmiş teklif kaybeden kartın kimliğini korur ve açılmaya devam eder.
    expect((await q<Doc & { customerId: string }>('sales.get-quotation.v1', { id: open.id })).customerId).toBe(dup)
    // Birleştirilmiş kart yeniden birleştirilemez ve etkinleştirilemez.
    await expect(run('contacts.merge-partners.v1', { keepId: keep, mergeId: dup })).rejects.toThrow(/zaten pasif/)

    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const form = await client.get(`/contacts/partners/${keep}/merge`)
    expect(form.status).toBe(200)
    expect(form.text).toContain('birleştirilsin')
    const card = await client.get(`/contacts/partners/${dup}`)
    expect(card.text).toContain('başka bir karta birleştirildi')
  })

  it('ekranlar: listeler, belge kaydı, satır ekleme ve kurulum sayfaları', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    const quotations = (await client.get('/sales/quotations')).text
    expect(quotations).toContain('TK-')
    expect(quotations).toContain('Kazanıldı')
    expect(quotations).not.toContain('@!component')
    expect((await client.get('/sales/orders')).text).toContain('SS-')
    expect((await client.get('/sales/quotations/new')).status).toBe(200)
    const created = await client.post('/sales/quotations', { customerId: plain, validUntil: '2099-12-31' })
    expect(created.status).toBe(303)
    const location = created.headers.get('location')!
    const id = /quotations\/([^/?]+)/.exec(location)![1]!
    const bad = await client.post(`/sales/quotations/${id}/lines`, { type: 'product', variantId, qty: '0' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('sıfırdan büyük olmalı')
    const added = await client.post(`/sales/quotations/${id}/lines`, { type: 'product', variantId, qty: '2' })
    expect(added.status).toBe(303)
    const page = await client.get(`/sales/quotations/${id}`)
    expect(page.text).toContain('Su 0,5 L')
    expect(page.text).toContain('240,00')
    expect((await client.get('/sales/terms')).text).toContain('Bayi Ticaret')
    expect((await client.get('/sales/lost-reasons')).text).toContain('Fiyat yüksek')
    expect((await client.get('/sales/settings')).status).toBe(200)
    expect((await client.get(`/sales/quotations/${id}/delete`)).status).toBe(200)
    expect((await client.post(`/sales/quotations/${id}/delete`)).status).toBe(303)
  })

  it('yazdırma: A4 çıktı şirket anteti taşır, etkinlik akışına "Yazdırıldı" düşer; sipariş dışa aktarma izin ister', async () => {
    const order = await run<Doc>('sales.create-order.v1', { customerId: plain, lines: [{ variantId, qty: '3' }] })
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const printed = await client.get(`/sales/orders/${order.id}/print`)
    expect(printed.status).toBe(200)
    expect(printed.text).toContain('Acme Ticaret A.Ş.')
    expect(printed.text).toContain('Satış siparişi')
    expect(printed.text).toContain(order.number)
    expect(printed.text).toContain('Kaşe / imza')
    const quotation = await run<Doc>('sales.create-quotation.v1', { customerId: plain, validUntil: '2099-12-31', lines: [{ variantId, qty: '1' }] })
    expect((await client.get(`/sales/quotations/${quotation.id}/print`)).text).toContain('Satış teklifi')
    const db = new Database(harness.dbFile, { readonly: true })
    const notes = db
      .prepare("SELECT resource_type, body FROM core_activity WHERE resource_id IN (?, ?) AND body = 'Yazdırıldı.'")
      .all(order.id, quotation.id) as Array<{ resource_type: string }>
    db.close()
    expect(notes.map((n) => n.resource_type).sort()).toEqual(['sales.order', 'sales.quotation'])
    expect((await client.get(`/sales/orders/${order.id}`)).text).toContain('Yazdır')

    const csv = await client.get('/sales/orders/export')
    expect(csv.status).toBe(200)
    expect(csv.headers.get('content-type')).toContain('text/csv')
    expect(csv.text).toContain(order.number)
    expect(csv.text).toContain('Delta Gıda A.Ş.')
    expect((await client.get('/sales/orders')).text).toContain('Dışa aktar')
    await expect(q('sales.export-orders.v1', {}, repA)).rejects.toThrow(/yetkiniz yok/)
  })

  it('menü: müşteriler, fiyat listeleri, onay kuralları ve numara serileri kısayolları', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    for (const [from, to] of [
      ['/sales/go/customers', '/contacts/customers'],
      ['/sales/go/pricelists', '/product/pricelists'],
      ['/sales/go/approval-rules', '/base/approval-rules'],
      ['/sales/go/sequences', '/base/sequences'],
    ] as const) {
      const r = await client.get(from)
      expect(r.status, from).toBe(302)
      expect(r.headers.get('location'), from).toBe(to)
      expect((await client.get(to)).status, to).toBe(200)
    }
    const menu = (await client.get('/sales/orders')).text
    for (const label of ['Müşteriler', 'Fiyat listeleri', 'Onay kuralları', 'Numara serileri']) expect(menu).toContain(label)
  })
})
