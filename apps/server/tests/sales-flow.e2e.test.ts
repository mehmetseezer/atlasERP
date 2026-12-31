/**
 * Satış işinin takibi (ADR-0070): temsilci taslağı onaya gönderir, yönetici geri verir ya da onaylar; söz verilen tarih depoya
 * gider; teklif takip edilir ve siparişe müşterinin numarasıyla döner; satırlar tabloda düzeltilir; belge kopyalanır;
 * faturalanacaklar tek listeden faturalanır; teklif sonuçları ve sabah hatırlatmaları.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness, withInvoiceAddress } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Katalog-Sifre-26X'

interface Doc {
  id: string
  number: string
  status: string
  version: number
  submittedAt?: string
  salesRepUserId?: string | null
  committedDate?: string
  requestedDate?: string
  customerPoNo?: string
  followUpDate?: string
  orderId?: string | null
  totals: { total: string }
  lines: Array<{ id: string; description: string; qty: string; unitPrice: string; discounts: string[] }>
}
type Transfer = { id: string; status: string; scheduledDate: string; lines: Array<{ id: string }> }

/** Şirket günü (Türkiye) */
const day = (offset = 0) => new Date(Date.now() + 3 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10)

describe('Satış · işin takibi', () => {
  let harness: HttpHarness
  let companyId: string
  let customer: string
  let water: string
  let soda: string
  let sodaProduct: { id: string; version: number }
  let warehouseId: string
  let rep: string
  let manager: string

  const run = <T = Doc>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T = Doc>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const getOrder = (id: string) => q('sales.get-order.v1', { id })
  const getQuote = (id: string) => q('sales.get-quotation.v1', { id })
  const order = (as?: string, over: Record<string, unknown> = {}) => run('sales.create-order.v1', { customerId: customer, lines: [{ variantId: water, qty: '10' }], ...over }, as)
  const sentQuote = async (as?: string, over: Record<string, unknown> = {}) => {
    const d = await run('sales.create-quotation.v1', { customerId: customer, validUntil: day(30), lines: [{ variantId: water, qty: '1' }], ...over }, as)
    return run('sales.send-quotation.v1', { id: d.id, version: d.version }, as)
  }
  const confirmed = async (over: Record<string, unknown> = {}) => {
    const o = await order(undefined, over)
    return run('sales.confirm-order.v1', { id: o.id, version: o.version })
  }
  const transfers = (id: string) => q<Transfer[]>('stock.list-transfers-by-source.v1', { type: 'sales.order', id })
  const inbox = (userId: string, kind: string) => {
    const db = new Database(harness.dbFile, { readonly: true })
    const rows = db.prepare('SELECT title, body FROM core_notifications WHERE user_id = ? AND kind = ? ORDER BY rowid').all(userId, kind) as Array<{ title: string; body: string }>
    db.close()
    return rows
  }
  const login = async (email: string, password = PASSWORD) => {
    const client = harness.client()
    await client.login(email, password)
    await client.get('/sales/workspace')
    return client
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'stock', 'finance'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    warehouseId = (await run<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    const taxes = await q<Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>>('base.list-taxes.v1', {})
    const vat = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator)!.id
    const taxGroupId = (await run<{ id: string }>('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat], purchaseTaxIds: [vat] })).id
    const product = async (code: string, name: string) => {
      const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { code, name, type: 'stockable', uomCode: 'C62', taxGroupId })
      const active = await run<{ version: number }>('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
      return { id: p.id, version: active.version, variantId: p.variants[0]!.id }
    }
    water = (await product('SU-05', 'Su 0,5 L')).variantId
    const s = await product('SODA', 'Maden suyu')
    soda = s.variantId
    sodaProduct = s
    const list = await run<{ id: string }>('product.create-pricelist.v1', { code: 'GENEL', name: 'Genel', currencyCode: 'TRY', isDefault: true, priority: 50 })
    await run('product.save-pricelist-item.v1', { pricelistId: list.id, appliesTo: 'all', price: '100' })
    const receipt = await run<Transfer>('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: day(), lines: [{ variantId: water, qty: '100', unitCost: '10' }] })
    await run('stock.confirm-transfer.v1', { id: receipt.id })
    await run('stock.validate-transfer.v1', { id: receipt.id })
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    customer = await withInvoiceAddress(
      harness,
      companyId,
      (await run<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Delta Gıda A.Ş.', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId, roles: ['customer'] })).id
    )
    // Hazır rollerle: işin gerçek kullanıcıları neyi yapabiliyorsa o denenir.
    await run('base.add-business-roles.v1', {})
    const roles = new Map((await q<Array<{ id: string; name: string }>>('base.list-roles.v1', {})).map((r) => [r.name, r.id]))
    const user = async (name: string, email: string, role: string) =>
      (await run<{ id: string }>('base.create-user.v1', { name, email, password: PASSWORD, roleIds: [roles.get(role)!] })).id
    rep = await user('Temsilci', 'temsilci@acme.test', 'Satış temsilcisi')
    manager = await user('Yönetici', 'yonetici@acme.test', 'Satış yöneticisi')
    await run('sales.create-team.v1', { code: 'IST', name: 'İstanbul', leaderId: manager, active: true, lines: [{ userId: rep }] })
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('temsilci onaya gönderir, yönetici geri verir, düzeltilen sipariş onaylanır', async () => {
    let o = await order(rep)
    // Temsilci seçilmeyen belge açanındır; hatırlatma ve ekip listesi sahipsiz kalmaz.
    expect(o.salesRepUserId).toBe(rep)
    await expect(run('sales.confirm-order.v1', { id: o.id, version: o.version }, rep)).rejects.toThrow()
    o = await run('sales.submit-order.v1', { id: o.id, version: o.version }, rep)
    expect(o).toMatchObject({ status: 'draft', submittedAt: expect.stringContaining('T') })
    expect(inbox(manager, 'sales.order-submitted')).toEqual([{ title: 'Onayınızı bekleyen satış siparişi', body: expect.stringContaining('Delta Gıda A.Ş.') }])
    await expect(run('sales.submit-order.v1', { id: o.id, version: o.version }, rep)).rejects.toThrow(/zaten onaya/)
    expect((await (await login('yonetici@acme.test')).get('/sales/workspace')).text).toContain(`/sales/orders/${o.id}`)

    await expect(run('sales.send-back-order.v1', { id: o.id, version: o.version, note: 'x' }, rep)).rejects.toThrow()
    o = await run('sales.send-back-order.v1', { id: o.id, version: o.version, note: 'Adet 20 olmalı' }, manager)
    expect(o.submittedAt).toBeFalsy()

    // Temsilci satırı ekranda düzeltir ve yeniden gönderir.
    const client = await login('temsilci@acme.test')
    const page = await client.get(`/sales/orders/${o.id}`)
    expect(page.text).toContain('Onaya gönder')
    expect(page.text).toContain('Stokta 100')
    const line = o.lines[0]!.id
    const edit = (version: number, fields: Record<string, string>) => client.post(`/sales/orders/${o.id}/lines`, { version: String(version), ...fields })
    expect((await edit(o.version, { [`qty_${line}`]: '20', [`discount_${line}`]: '10+5' })).status).toBe(303)
    const edited = await getOrder(o.id)
    expect(edited.lines[0]).toMatchObject({ qty: '20', discounts: ['10', '5', expect.anything()] })
    // Eski sayfadan gelen kayıt başkasının değişikliğini ezmez.
    expect((await edit(o.version, { [`qty_${line}`]: '1' })).status).toBe(422)
    const bad = await edit(edited.version, { [`qty_${edited.lines[0]!.id}`]: 'çok' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('value="çok"')
    expect((await getOrder(o.id)).lines[0]!.qty).toBe('20')
    // Başlıkla birlikte kaydedilen satır değişikliği de yazılır (Kaydet düğmesi).
    const saved = await client.post(`/sales/orders/${o.id}`, {
      version: String(edited.version),
      customerId: customer,
      documentDate: day(),
      customerPoNo: 'PO-9',
      [`qty_${edited.lines[0]!.id}`]: '25',
    })
    expect(saved.status).toBe(303)
    expect(await getOrder(o.id)).toMatchObject({ customerPoNo: 'PO-9', lines: [{ qty: '25', discounts: ['10', '5', expect.anything()] }] })
    expect((await client.post(`/sales/orders/${o.id}/actions/submit`)).status).toBe(303)
    const again = await getOrder(o.id)
    expect((await run('sales.confirm-order.v1', { id: o.id, version: again.version }, manager)).status).toBe('confirmed')
  })

  it('söz verilen tarih açık sevk emrini de taşır; geçmiş gün söz verilmez', async () => {
    const o = await confirmed({ requestedDate: day(3) })
    expect((await transfers(o.id))[0]!.scheduledDate).toBe(day(3))
    await expect(run('sales.set-order-promise-date.v1', { id: o.id, version: o.version, date: day(-1) })).rejects.toThrow()
    await expect(run('sales.set-order-promise-date.v1', { id: o.id, version: o.version, date: day(6) }, rep)).rejects.toThrow()
    const now = await run('sales.set-order-promise-date.v1', { id: o.id, version: o.version, date: day(6), note: 'Üretim gecikti' })
    expect(now.committedDate).toBe(day(6))
    expect((await transfers(o.id)).map((t) => t.scheduledDate)).toEqual([day(6)])
  })

  it('teklif takip edilir ve siparişe müşterinin numarası ve teslim günüyle döner', async () => {
    let quote = await sentQuote(rep)
    expect(quote.followUpDate).toBeTruthy()
    quote = await run('sales.plan-quotation-follow-up.v1', { id: quote.id, version: quote.version, date: day(2), note: 'Fiyatı patrona soracak' }, rep)
    expect(quote.followUpDate).toBe(day(2))
    await expect(run('sales.plan-quotation-follow-up.v1', { id: quote.id, version: quote.version, date: day(-1) }, rep)).rejects.toThrow()

    const client = await login('temsilci@acme.test')
    expect((await client.get(`/sales/quotations/${quote.id}/convert`)).text).toContain('Müşteri sipariş no')
    const failed = await client.post(`/sales/quotations/${quote.id}/actions/confirm`, { version: String(quote.version), customerPoNo: 'PO-77', requestedDate: 'yarın' })
    expect(failed.status).toBe(422)
    expect(failed.text).toContain('value="PO-77"')
    const done = await client.post(`/sales/quotations/${quote.id}/actions/confirm`, { version: String(quote.version), customerPoNo: 'PO-77', requestedDate: day(9) })
    expect(done.status).toBe(303)
    const { orderId } = await getQuote(quote.id)
    expect(await getOrder(orderId!)).toMatchObject({ customerPoNo: 'PO-77', requestedDate: day(9) })
    // Kazanıldı işaretlenip siparişi açılmamış teklif de siparişe döner; ikinci sipariş açılmaz.
    const won = await sentQuote()
    const marked = await run('sales.mark-quotation-won.v1', { id: won.id, version: won.version })
    await run('sales.confirm-quotation.v1', { id: won.id, version: marked.version })
    await expect(run('sales.confirm-quotation.v1', { id: won.id, version: (await getQuote(won.id)).version })).rejects.toThrow()
  })

  it('kopya güncel fiyatla açılır, satılmayan ürünü almaz', async () => {
    const o = await order(undefined, { lines: [{ variantId: water, qty: '3', unitPrice: '80' }, { variantId: soda, qty: '2' }] })
    const phased = await run<{ version: number }>('product.change-lifecycle.v1', { id: sodaProduct.id, version: sodaProduct.version, to: 'phase_out' })
    await run('product.change-lifecycle.v1', { id: sodaProduct.id, version: phased.version, to: 'obsolete' })
    const copied = await run<{ id: string; skipped: string[] }>('sales.copy-document.v1', { kind: 'order', id: o.id })
    expect(copied.skipped).toEqual(['Maden suyu'])
    const copy = await getOrder(copied.id)
    expect(copy).toMatchObject({ status: 'draft' })
    expect(copy.lines).toMatchObject([{ qty: '3', unitPrice: expect.stringMatching(/^100(\.0+)?$/) }])
  })

  it('faturalanacaklar tek listededir; seçilen siparişlerin taslağı birlikte açılır', async () => {
    const o = await confirmed({ salesRepUserId: manager, lines: [{ variantId: water, qty: '5' }] })
    const [t] = await transfers(o.id)
    await run('stock.validate-transfer.v1', { id: t!.id, lines: [{ lineId: t!.lines[0]!.id, qtyDone: '5' }] })
    expect((await harness.drainOutbox()).dead).toBe(0)
    type Billable = { canInvoice: boolean; rows: Array<{ orderId: string; amount: string; draftInvoiceId: string | null }> }
    const mine = async (as?: string) => (await q<Billable>('sales.list-billable-orders.v1', {}, as)).rows.find((r) => r.orderId === o.id)
    expect(await mine()).toMatchObject({ amount: '600.00', draftInvoiceId: null })
    // Temsilci kendisinin olmayan siparişi görmez.
    expect(await mine(rep)).toBeUndefined()
    const client = await login('yonetici@acme.test')
    expect((await client.get('/sales/billing')).text).toContain(o.number)
    expect((await client.post('/sales/billing')).status).toBe(422)
    expect((await client.post('/sales/billing', { orderIds: o.id })).status).toBeLessThan(400)
    expect((await mine())!.draftInvoiceId).toBeTruthy()
    const docs = await q<{ deliveries: Array<{ status: string }>; invoices: Array<{ status: string; payable: string }> }>('sales.get-order-documents.v1', { id: o.id }, manager)
    expect(docs.deliveries).toMatchObject([{ status: 'done' }])
    expect(docs.invoices).toMatchObject([{ status: 'draft' }])
  })

  it('müşteri özeti: limit, borç ve açık siparişler; finans izni olmayan borcu görmez', async () => {
    const card = (as?: string) => q<{ creditLimit: string | null; balance: string | null; openOrders: string }>('sales.get-customer-card.v1', { customerId: customer }, as)
    expect(await card(manager)).toMatchObject({ balance: expect.any(String), creditLimit: null })
    expect((await card(rep)).balance).not.toBeNull()
    expect(Number((await card()).openOrders)).toBeGreaterThan(0)
    const role = await run<{ id: string }>('base.create-role.v1', { name: 'Yalnız sipariş', permissions: ['sales.order.read', 'sales.order.read-all', 'contacts.partner.read', 'product.product.read', 'product.pricelist.read'] })
    const limited = await run<{ id: string }>('base.create-user.v1', { name: 'Kısıtlı', email: 'kisitli@acme.test', password: PASSWORD, roleIds: [role.id] })
    expect((await card(limited.id)).balance).toBeNull()
    const o = await order(undefined, { salesRepUserId: limited.id })
    const page = await (await login('kisitli@acme.test')).get(`/sales/orders/${o.id}`)
    expect(page.status).toBe(200)
    expect(page.text).not.toContain('Onaya gönder')
  })

  it('teklif sonuçları kazanma oranını ve kayıp nedenlerini verir', async () => {
    const lost = await sentQuote()
    await run('sales.save-lost-reason.v1', { code: 'FIYAT', name: 'Fiyat yüksek' })
    const reason = (await q<Array<{ id: string; name: string }>>('sales.list-lost-reasons.v1', {}))[0]!
    await run('sales.mark-quotation-lost.v1', { id: lost.id, version: lost.version, reasonId: reason.id })
    const report = await q<{ totals: Record<string, number>; reasons: unknown[] }>('sales.report-quotation-outcomes.v1', { from: day(-1), to: day(1), groupBy: 'rep' })
    expect(report.totals).toMatchObject({ won: 2, lost: 1, winPercent: 67 })
    expect(report.reasons).toMatchObject([{ name: reason.name, count: 1 }])
    const client = await login(ADMIN.email, ADMIN.password)
    for (const path of ['/sales/reports/quotation-outcomes?groupBy=month', '/sales/orders', '/sales/quotations', '/sales/settings', '/sales/workspace']) {
      const page = await client.get(path)
      expect(page.status, path).toBe(200)
      expect(page.text, path).not.toMatch(/undefined|\[object|@!component/)
    }
  })

  it('sabah hatırlatmaları: takip günü ve süresi dolan teklif temsilciye bir kez bildirilir', async () => {
    const quote = await sentQuote(rep, { validUntil: day(3) })
    await run('sales.plan-quotation-follow-up.v1', { id: quote.id, version: quote.version, date: day() }, rep)
    await harness.runSchedule('sales.reminders')
    await harness.drainJobs()
    expect(inbox(rep, 'sales.quotation-follow-up')).toMatchObject([{ body: expect.stringContaining('Delta Gıda A.Ş.') }])
    expect(inbox(rep, 'sales.quotation-expiring')).toHaveLength(1)
    await expect(run('sales.send-reminders.v1', {}, manager)).rejects.toThrow()
  })
})
