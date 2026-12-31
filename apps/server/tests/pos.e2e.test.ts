/** pos modülü (Modül Kitapçığı pos, MVP ve v1.1). Kabul kriterleri "kabul N" işaretiyle. */
import { randomBytes, randomUUID } from 'node:crypto'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Magaza-Parola-1'
const PIN = '4821'
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

interface Doc {
  id: string
  version: number
}
interface Receipt extends Doc {
  number: string
  kind: string
  status: string
  total: string
  taxTotal: string
  ecrReceiptNo: string
  ecrStatus: string
  earchiveNo: string
  reviewNote: string
  offline: boolean
}
interface ReceiptDetail extends Receipt {
  lines: Array<{ id: string; qty: string; total: string }>
  voidable: boolean
  returns: unknown[]
}
interface Shift extends Doc {
  number: string
  status: string
  difference: string | null
  expectedCash: string | null
  invoiceId: string | null
  returnInvoiceId: string | null
  postError: string
  zReportNo: string
}
interface Invoice extends Doc {
  status: string
  totals: { total: string; payable?: string }
  edocumentPolicy: string
  isReturn: boolean
  source: unknown
}
interface Catalog {
  variantId: string
  prices: Array<{ uomCode: string; price: string }>
}
interface Sold {
  id: string
  number: string
  total: string
}
interface Reply<T> {
  status: number
  body: T & { message: string; fields: Record<string, string>; uncertain?: boolean }
}

describe('Perakende satış', () => {
  let harness: HttpHarness
  let companyId: string
  let warehouseId: string
  let taxGroupId: string
  let pricelistId: string
  let retail: string
  let storeId: string
  let cashboxId: string
  let posAccountId: string
  let cashier: { id: string; web: CookieClient }
  let manager: { id: string; web: CookieClient }
  let managerCard: string
  let web: CookieClient
  let next = 0

  const cmd = <T = Doc>(name: string, input: unknown, as?: string) => harness.dispatch<T>(`${name}.v1`, input, companyId, as)
  const ask = <T>(name: string, input: unknown = {}, as?: string) => harness.query<T>(`${name}.v1`, input, companyId, as)
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      expect(await harness.drainOutbox()).toMatchObject({ dead: 0 })
      expect(await harness.drainJobs()).toMatchObject({ dead: 0 })
    }
  }
  const settings = async (patch: Record<string, unknown>) => {
    const { version, companyId: _company, updatedAt: _updated, ...rest } = await ask<Record<string, unknown> & { version: number }>('pos.get-settings')
    await cmd('pos.update-settings', { ...rest, ...patch, version })
  }
  const notices = (user: string, kind: string) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare('SELECT title, body FROM core_notifications WHERE user_id = ? AND kind = ?').all(user, kind) as Array<{ title: string; body: string }>
    file.close()
    return rows
  }
  /** Raf fiyatı KDV dahil ürün; istenirse stoklu. */
  const product = async (price: string, stock = '100', over: Record<string, unknown> = {}) => {
    const p = await cmd<Doc & { variants: Array<{ id: string }> }>('product.create-product', { name: `Ürün ${++next}`, type: 'stockable', uomCode: 'C62', taxGroupId, ...over })
    await cmd('product.change-lifecycle', { id: p.id, version: p.version, to: 'active' })
    await cmd('product.save-pricelist-item', { pricelistId, appliesTo: 'template', targetId: p.id, price })
    const variantId = p.variants[0]!.id
    if (Number(stock)) {
      const t = await cmd('stock.create-transfer', { type: 'receipt', warehouseId, scheduledDate: today(), lines: [{ variantId, qty: stock, unitCost: '10' }] })
      await cmd('stock.confirm-transfer', { id: t.id })
      await cmd('stock.validate-transfer', { id: t.id })
    }
    return variantId
  }
  const onHand = async (variantId: string) => (await ask<{ onHand: string }>('stock.get-availability', { variantId })).onHand
  const register = (over: Record<string, unknown> = {}) =>
    cmd('pos.create-register', { code: `K${++next}`, name: `Kasa ${next}`, storeId, cashboxId, cardAccountId: posAccountId, ecrProvider: 'test', ecrDeviceId: 'DENEME-1', active: true, ...over })
  const open = (registerId: string, openingCash = '100', as = cashier.id) => cmd<Shift>('pos.open-shift', { registerId, openingCash }, as)
  const shiftOf = (id: string) => ask<Shift>('pos.get-shift-detail', { id })
  const receiptOf = (id: string) => ask<ReceiptDetail>('pos.get-receipt-detail', { id })
  const receipts = async (registerId: string) => (await ask<Array<Receipt & { registerId: string }>>('pos.list-receipts')).filter((r) => r.registerId === registerId)

  /** Kasa ekranının JSON uçları */
  const post = async <T = Sold>(registerId: string, path: string, body: unknown, who = cashier): Promise<Reply<T>> => {
    const r = await who.web.request('POST', `/pos/terminal/${registerId}/${path}`, { body: JSON.stringify(body), headers: { 'content-type': 'application/json', accept: 'application/json', 'x-csrf-token': who.web.csrfToken } })
    return { status: r.status, body: JSON.parse(r.text) as Reply<T>['body'] }
  }
  const sale = (variantId: string, unitPrice: string, qty = '1', over: Record<string, unknown> = {}) => {
    const amount = (Number(unitPrice) * Number(qty)).toFixed(2)
    return { uuid: randomUUID(), lines: [{ variantId, uomCode: 'C62', qty, unitPrice }], payments: [{ method: 'cash', amount }], ...over }
  }
  const sell = async (registerId: string, input: unknown): Promise<Sold> => {
    const r = await post(registerId, 'checkout', input)
    expect(r.status, r.body.message).toBe(200)
    return r.body
  }
  const approve = async (registerId: string, purpose: string, pin = PIN) => (await post<{ approved: boolean; approvalId: string }>(registerId, 'approve', { managerId: managerCard, pin, purpose })).body
  const close = (registerId: string, shiftId: string, countedCash: string, over: Record<string, unknown> = {}) => post<{ number: string; difference: string; warning: string }>(registerId, 'close', { shiftId, countedCash, ...over })
  const employee = async (name: string, role: string) => {
    await cmd('base.add-business-roles', {})
    const roleId = (await ask<Array<{ id: string; name: string }>>('base.list-roles')).find((r) => r.name === role)!.id
    const { id } = await cmd('base.create-user', { name, email: `${name.toLowerCase()}@acme.test`, password: PASSWORD })
    await cmd('base.set-user-roles', { userId: id, roleIds: [roleId] })
    const client = harness.client()
    await client.login(`${name.toLowerCase()}@acme.test`, PASSWORD)
    await client.get('/')
    return { id, web: client }
  }

  beforeAll(async () => {
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'product', 'finance', 'stock', 'edocument', 'pos'],
      env: { ATLAS_EMBEDDED_WORKER: 'false', ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` },
    })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    const c = await ask<Doc>('base.get-company')
    await cmd('base.update-company', { id: c.id, version: c.version, code: 'ACME', legalName: 'Acme Ticaret A.Ş.', taxNumber: '1234567808', taxOffice: 'Kadıköy', address: 'Bağdat Cad. No 1' })
    warehouseId = (await cmd('stock.create-warehouse', { code: 'MGZ', name: 'Mağaza deposu' })).id
    const vat20 = (await ask<Array<{ id: string; type: string; isActive: boolean; rateText: string }>>('base.list-taxes')).find((t) => t.type === 'vat' && t.isActive && t.rateText === '%20')!
    taxGroupId = (await cmd('product.create-tax-group', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat20.id], purchaseTaxIds: [vat20.id] })).id
    pricelistId = (await cmd('product.create-pricelist', { code: 'RAF', name: 'Raf fiyatları', currencyCode: 'TRY', includesTax: true, isDefault: true })).id
    retail = await withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner', { kind: 'company', name: 'Perakende Müşteri', countryCode: 'DE', foreignTaxId: 'DE100000001', roles: ['customer'] })).id)
    cashboxId = (await cmd('finance.create-cashbox', { code: 'MGZ-1', name: 'Mağaza kasası' })).id
    posAccountId = (await cmd('finance.create-bank-account', { code: 'POS-1', name: 'Banka POS', type: 'pos' })).id
    const e = await ask<Doc>('edocument.get-settings')
    await cmd('edocument.update-settings', { efaturaSince: '2025-01-01', earsivSince: '2025-01-01', senderCity: 'İstanbul', senderDistrict: 'Kadıköy', version: e.version })
    await cmd('edocument.create-series', { kind: 'earsiv', prefix: 'PRK', year: Number(today().slice(0, 4)) })

    manager = await employee('Derya', 'Mağaza müdürü')
    cashier = await employee('Can', 'Kasiyer')
    storeId = (await cmd('pos.create-store', { code: 'KDK', name: 'Kadıköy', warehouseId, pricelistId, customerId: retail, managerId: manager.id, address: 'Moda Cad. No 3', active: true })).id
    await cmd('pos.create-cashier', { storeId, userId: cashier.id, role: 'cashier' })
    managerCard = (await cmd('pos.create-cashier', { storeId, userId: manager.id, role: 'manager' })).id
    await cmd('pos.set-cashier-pin', { id: managerCard, pin: PIN })
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 1: vardiya açık değilken satış yapılamaz; açılınca satış stoktan düşer, fiş cihazda basılır', async () => {
    const [k, v] = [await register(), await product('119.90', '10')]
    const refused = await post(k.id, 'checkout', sale(v, '119.90'))
    expect(refused.status).toBe(409)
    expect(refused.body.message).toMatch(/vardiya/i)
    expect(await receipts(k.id)).toEqual([])

    await open(k.id)
    await expect(open(k.id)).rejects.toThrow(/vardiya açık/)
    const sold = await sell(k.id, sale(v, '119.90', '2'))
    expect(await receiptOf(sold.id)).toMatchObject({ status: 'paid', total: '239.80', taxTotal: '39.97', ecrStatus: 'printed', ecrReceiptNo: expect.stringMatching(/^DNM-/) })
    expect(await onHand(v)).toBe('8.000')
    // Stok yetmiyorsa ve ayar kapalıysa satış olmaz; hiçbir kayıt kalmaz.
    const short = await post(k.id, 'checkout', sale(v, '119.90', '9'))
    expect(short.status).toBe(409)
    expect(await onHand(v)).toBe('8.000')
    // Mağazada tanımlı olmayan kullanıcı kasayı kullanamaz.
    const stranger = await employee('Ela', 'Kasiyer')
    expect((await post(k.id, 'checkout', sale(v, '119.90'), stranger)).status).toBe(403)
  })

  it('kabul 2: çevrim dışı 5 fiş bir kez kaydedilir; yeniden gönderim çift kayıt açmaz', async () => {
    const [k, v] = [await register(), await product('50', '3')]
    await open(k.id)
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
    // Stok 3 olsa da mal verilmiştir: 5 satışın hepsi kaydedilir.
    const sales = [90, 40, 30, 20, 10].map((m) => ({ ...sale(v, '50'), offlineAt: at(m) }))
    const first = await post<{ results: Array<{ ok: boolean; message?: string }> }>(k.id, 'sync', { sales })
    expect(first.body.results.map((r) => r.message ?? r.ok)).toEqual([true, true, true, true, true])
    const again = await post<{ results: Array<{ ok: boolean }> }>(k.id, 'sync', { sales })
    expect(again.body.results.every((r) => r.ok)).toBe(true)
    const saved = await receipts(k.id)
    expect(saved).toHaveLength(5)
    expect(saved.every((r) => r.offline && r.status === 'paid' && /fiş numarası girilmedi/.test(r.reviewNote))).toBe(true)
    expect(await onHand(v)).toBe('-2.000')
    // Bir saatten uzun bekleyen satış mağazaya bildirilir.
    expect(notices(manager.id, 'pos.late-sync').length).toBeGreaterThan(0)
    // Aynı satış başka tutarla gelirse sessizce yutulmaz.
    const altered = await post<{ results: Array<{ ok: boolean; message?: string }> }>(k.id, 'sync', { sales: [{ ...sales[0], lines: [{ ...sales[0]!.lines[0], qty: '2' }], payments: [{ method: 'cash', amount: '100' }] }] })
    expect(altered.body.results).toMatchObject([{ ok: false, message: expect.stringContaining('farklı tutarla') }])
    // Hatalı satış öbürlerini durdurmaz.
    const mixed = await post<{ results: Array<{ ok: boolean }> }>(k.id, 'sync', { sales: [{ ...sale('yok', '50'), offlineAt: at(1) }, { ...sale(v, '50'), offlineAt: at(1) }] })
    expect(mixed.body.results.map((r) => r.ok)).toEqual([false, true])
  })

  it('kabul 3: kasa farkı doğru hesaplanır, eşik üstünde yönetici onayı ister; vardiya finansa aktarılır', async () => {
    const [k, v] = [await register(), await product('120', '20')]
    const shift = await open(k.id, '100')
    await sell(k.id, sale(v, '120'))
    await sell(k.id, sale(v, '120', '1', { payments: [{ method: 'cash', amount: '20', tendered: '50' }, { method: 'card', amount: '100', cardLast4: '1234' }] }))
    expect((await post(k.id, 'cash', { shiftId: shift.id, direction: 'out', amount: '40', reason: 'Bankaya yatırıldı' })).status).toBe(200)
    expect((await post(k.id, 'cash', { shiftId: shift.id, direction: 'out', amount: '1000', reason: 'Fazla' })).status).toBe(409)
    // Beklenen: 100 + 120 + 20 − 40 = 200
    const refused = await close(k.id, shift.id, '149.99')
    expect(refused).toMatchObject({ status: 422, body: { fields: { approvalId: expect.any(String) } } })
    expect(refused.body.message).toContain('-50,01')
    expect(await approve(k.id, 'difference', '9999')).toMatchObject({ approved: false })
    const { approvalId } = await approve(k.id, 'difference')
    const closed = await close(k.id, shift.id, '149.99', { approvalId })
    expect(closed, closed.body.message).toMatchObject({ status: 200, body: { difference: '-50.01', warning: '' } })
    expect(notices(manager.id, 'pos.cash-difference')).toHaveLength(1)

    const before = await ask<{ balance: string }>('finance.get-cashbox', { id: cashboxId })
    await settle()
    const done = await shiftOf(shift.id)
    expect(done, done.postError).toMatchObject({ status: 'closed', expectedCash: '200.00', difference: '-50.01', postError: '', zReportNo: expect.stringMatching(/^Z-/) })
    const invoice = await ask<Invoice>('finance.get-invoice', { id: done.invoiceId! })
    expect(invoice).toMatchObject({ status: 'draft', totals: { total: '240.00' } })
    // Finans kasası: +140 nakit satış − 40 çıkış − 50,01 noksan
    const after = await ask<{ balance: string }>('finance.get-cashbox', { id: cashboxId })
    expect((Number(after.balance) - Number(before.balance)).toFixed(2)).toBe('49.99')
    // Taslak fatura sonradan kesinleşince vardiyanın kendi tahsilatlarıyla kapanır.
    const { version } = await ask<{ version: number }>('finance.get-invoice', { id: done.invoiceId! })
    await cmd('finance.post-invoice', { id: done.invoiceId!, version })
    expect(await ask<Invoice>('finance.get-invoice', { id: done.invoiceId! })).toMatchObject({ status: 'posted', residual: '0.00' })
    // Onay bir kez kullanılır.
    const second = await open(k.id, '0')
    expect((await close(k.id, second.id, '60', { approvalId })).status).toBe(409)
    expect((await close(k.id, second.id, '50')).status).toBe(200)
    await settle()
    expect(await shiftOf(second.id)).toMatchObject({ status: 'closed', difference: '50.00', invoiceId: null })
  })

  it('kabul 4: e-Arşiv düzenlenen satış toplu faturada ikinci kez e-belge olmaz', async () => {
    await settings({ postInvoice: true })
    const [k, v] = [await register({ ecrProvider: '', ecrDeviceId: '' }), await product('240', '10')]
    const shift = await open(k.id, '0')
    const sold = await receiptOf((await sell(k.id, sale(v, '240'))).id)
    expect(sold.earchiveNo).toMatch(/^PRK\d{13}$/)
    // Alıcı fatura isterse adına düzenlenir.
    const buyer = { taxId: '10000000146', name: 'Ayşe Yılmaz', street: 'Moda Cad. 5', district: 'Kadıköy', city: 'İstanbul' }
    const named = await receiptOf((await sell(k.id, sale(v, '240', '1', { buyer }))).id)
    expect(named.earchiveNo).not.toBe(sold.earchiveNo)
    await settle()
    const documents = () => ask<Array<{ documentNo: string; source: { module: string; type: string; id: string } }>>('edocument.list-documents')
    const issued = await documents()
    expect(issued.map((d) => d.documentNo)).toEqual(expect.arrayContaining([sold.earchiveNo, named.earchiveNo]))

    expect((await close(k.id, shift.id, '480')).status).toBe(200)
    await settle()
    const done = await shiftOf(shift.id)
    expect(done, done.postError).toMatchObject({ status: 'closed', postError: '' })
    expect(await ask<Invoice>('finance.get-invoice', { id: done.invoiceId! })).toMatchObject({ status: 'posted', totals: { total: '480.00' } })
    expect(await ask('edocument.get-document-status-by-source', { module: 'finance', type: 'invoice', id: done.invoiceId! })).toBeNull()
    expect(await documents()).toHaveLength(issued.length)
    await settings({ postInvoice: false })
  })

  it('otomatik kesinleşme açıkken iadeli vardiya takılmadan kapanır; iade faturası vardiya numarasını taşır', async () => {
    await settings({ postInvoice: true })
    const [k, v] = [await register(), await product('120', '10')]
    const shift = await open(k.id, '0')
    const sold = await receiptOf((await sell(k.id, sale(v, '120', '2', { payments: [{ method: 'cash', amount: '240' }] }))).id)
    const { approvalId } = await approve(k.id, 'return')
    const back = await post(k.id, 'returns', { uuid: randomUUID(), receiptId: sold.id, lines: [{ lineId: sold.lines[0]!.id, qty: '1' }], method: 'cash', reason: 'Beğenilmedi', approvalId })
    expect(back.status, back.body.message).toBe(200)
    expect((await close(k.id, shift.id, '120')).status).toBe(200)
    await settle()
    const done = await shiftOf(shift.id)
    expect(done, done.postError).toMatchObject({ status: 'closed', postError: '' })
    expect(await ask<Invoice>('finance.get-invoice', { id: done.invoiceId! })).toMatchObject({ status: 'posted', totals: { total: '240.00' } })
    expect(await ask<Invoice>('finance.get-invoice', { id: done.returnInvoiceId! })).toMatchObject({ status: 'posted', type: 'sale_return', supplierInvoiceNo: shift.number, totals: { total: '120.00' } })
    await settings({ postInvoice: false })
  })

  it('iskonto sınırını aşan satış PIN onayı ister; beş yanlış PIN kilitler', async () => {
    const [k, v] = [await register(), await product('100')]
    await open(k.id)
    const input = { uuid: randomUUID(), lines: [{ variantId: v, uomCode: 'C62', qty: '1', unitPrice: '100', discountRate: '20' }], payments: [{ method: 'cash', amount: '80' }] }
    expect(await post(k.id, 'checkout', input)).toMatchObject({ status: 422, body: { fields: { approvalId: expect.any(String) } } })
    // İade onayı iskontoda geçmez.
    const wrong = await approve(k.id, 'return')
    expect((await post(k.id, 'checkout', { ...input, approvalId: wrong.approvalId })).status).toBe(409)
    const { approvalId } = await approve(k.id, 'discount')
    const sold = await sell(k.id, { ...input, approvalId })
    expect(await receiptOf(sold.id)).toMatchObject({ total: '80.00', approvedById: manager.id })
    for (let i = 0; i < 5; i++) expect(await approve(k.id, 'discount', '0000')).toMatchObject({ approved: false })
    expect(await approve(k.id, 'discount')).toMatchObject({ approved: false, message: expect.stringContaining('kilitlendi') })
    await cmd('pos.set-cashier-pin', { id: managerCard, pin: PIN })
    expect(await approve(k.id, 'discount')).toMatchObject({ approved: true })
  })

  it('cihaz hatasında satış tamamlanmaz; yanıt alınamazsa aynı sepet yeniden denenir (iş kuralı 4)', async () => {
    const [bad, v] = [await register({ ecrDeviceId: 'HATA' }), await product('10', '5')]
    const shift = await open(bad.id, '0')
    const input = sale(v, '10')
    const failed = await post(bad.id, 'checkout', input)
    expect(failed).toMatchObject({ status: 409, body: { message: expect.stringContaining('kâğıt bitti') } })
    expect(failed.body.uncertain).toBeUndefined()
    expect(await onHand(v)).toBe('5.000')
    expect(notices(manager.id, 'pos.ecr-failed').length).toBeGreaterThan(0)
    // Tamamlanmamış satış varken vardiya kapanmaz; silinince kapanır.
    expect((await close(bad.id, shift.id, '0')).status).toBe(409)
    const [draft] = await receipts(bad.id)
    expect((await post(bad.id, 'discard', { id: draft!.id })).status).toBe(200)

    const lost = await register({ ecrDeviceId: 'KOPUK' })
    await open(lost.id, '0')
    const again = sale(v, '10')
    expect(await post(lost.id, 'checkout', again)).toMatchObject({ status: 409, body: { uncertain: true } })
    const [pending] = await receipts(lost.id)
    expect(pending).toMatchObject({ status: 'draft', ecrStatus: 'pending' })
    expect((await post(lost.id, 'discard', { id: pending!.id })).status).toBe(409)
    expect((await post(lost.id, 'checkout', again)).status).toBe(409)
    expect(await receipts(lost.id)).toHaveLength(1)
  })

  it('iade: satılandan çok alınmaz, stok geri girer, ayrı iade faturası olur; fişsiz iade ayara ve onaya bağlıdır', async () => {
    const [k, v] = [await register(), await product('60', '10')]
    const shift = await open(k.id, '500')
    const sold = await receiptOf((await sell(k.id, sale(v, '60', '3'))).id)
    const found = await cashier.web.get(`/pos/terminal/${k.id}/returnable?number=${sold.ecrReceiptNo}`)
    expect(JSON.parse(found.text)).toMatchObject({ receiptId: sold.id, lines: [{ qty: '3', total: '180.00' }] })
    const back = (qty: string, over: Record<string, unknown> = {}) => ({ uuid: randomUUID(), receiptId: sold.id, lines: [{ lineId: sold.lines[0]!.id, qty }], method: 'cash', reason: 'Beğenilmedi', ...over })
    expect((await post(k.id, 'returns', back('4'))).status).toBe(409)
    expect((await post(k.id, 'returns', back('1'))).body.total).toBe('60.00')
    expect((await post(k.id, 'returns', back('2'))).body.total).toBe('120.00')
    expect(await receiptOf(sold.id)).toMatchObject({ status: 'returned', voidable: false })
    expect(await onHand(v)).toBe('10.000')

    const loose = { uuid: randomUUID(), lines: [{ variantId: v, uomCode: 'C62', qty: '1' }], method: 'cash', reason: 'Fişi yok' }
    expect((await post(k.id, 'returns', loose)).status).toBeGreaterThanOrEqual(400)
    await settings({ returnWithoutReceipt: true })
    expect(await post(k.id, 'returns', loose)).toMatchObject({ status: 422, body: { fields: { approvalId: expect.any(String) } } })
    const { approvalId } = await approve(k.id, 'return')
    expect((await post(k.id, 'returns', { ...loose, approvalId })).status).toBe(200)
    await settings({ returnWithoutReceipt: false })

    // Nakit: 500 + 180 − 180 − 60
    expect((await close(k.id, shift.id, '440')).body.difference).toBe('0.00')
    await settle()
    const done = await shiftOf(shift.id)
    expect(done, done.postError).toMatchObject({ status: 'closed' })
    expect(await ask<Invoice>('finance.get-invoice', { id: done.invoiceId! })).toMatchObject({ totals: { total: '180.00' } })
    expect(await ask<Invoice>('finance.get-invoice', { id: done.returnInvoiceId! })).toMatchObject({ totals: { total: '240.00' } })
  })

  it('iptal: aynı vardiyada mal ve ödeme geri döner, e-Arşiv iptal edilir; kasiyer iptal edemez', async () => {
    const [k, v] = [await register({ ecrProvider: '', ecrDeviceId: '' }), await product('30', '5')]
    const shift = await open(k.id, '0')
    const sold = await sell(k.id, sale(v, '30', '2'))
    expect((await cashier.web.post(`/pos/receipts/${sold.id}/void`, { reason: 'Yanlış ürün' })).status).toBe(403)
    const voided = await manager.web.post(`/pos/receipts/${sold.id}/void`, { reason: 'Yanlış ürün' })
    expect(voided.status, voided.text.slice(0, 300)).toBe(303)
    expect(await receiptOf(sold.id)).toMatchObject({ status: 'voided' })
    expect(await onHand(v)).toBe('5.000')
    expect((await close(k.id, shift.id, '0')).body.difference).toBe('0.00')
    await settle()
    expect(await shiftOf(shift.id)).toMatchObject({ status: 'closed', invoiceId: null })
  })

  it('hediye çeki satılır, kısmen harcanır, bakiyeyi aşamaz; çek satışı ciroya girmez', async () => {
    const [k, v] = [await register(), await product('80', '5')]
    const shift = await open(k.id, '0')
    const code = `HC-${randomBytes(4).toString('hex').toUpperCase()}`
    expect((await post(k.id, 'gift-cards', { uuid: randomUUID(), code, amount: '100', payment: { method: 'cash', amount: '100' } })).status).toBe(200)
    await sell(k.id, sale(v, '80', '1', { payments: [{ method: 'gift', amount: '80', giftCode: code }] }))
    const left = await cashier.web.get(`/pos/terminal/${k.id}/gift-card?code=${code}`)
    expect(JSON.parse(left.text)).toMatchObject({ balance: '20.00' })
    expect((await post(k.id, 'checkout', sale(v, '80', '1', { payments: [{ method: 'gift', amount: '80', giftCode: code }] }))).status).toBe(409)
    expect((await close(k.id, shift.id, '100')).body.difference).toBe('0.00')
    await settle()
    const done = await shiftOf(shift.id)
    expect(done, done.postError).toMatchObject({ status: 'closed', salesTotal: '80.00', giftTotal: '80.00' })
  })

  it('fatura sınırını geçen satış alıcı bilgisi olmadan tamamlanmaz', async () => {
    const [k, v] = [await register(), await product('12000', '3')]
    await open(k.id)
    const input = sale(v, '12000')
    expect(await post(k.id, 'checkout', input)).toMatchObject({ status: 422, body: { fields: { buyer: expect.any(String) } } })
    const buyer = { taxId: '10000000146', name: 'Ayşe Yılmaz', street: 'Moda Cad. 5', district: 'Kadıköy', city: 'İstanbul' }
    const sold = await receiptOf((await sell(k.id, { ...input, buyer })).id)
    expect(sold).toMatchObject({ ecrReceiptNo: '', earchiveNo: expect.stringMatching(/^PRK/) })
  })

  it('stok vardiya kapanışında düşer; fiyat değişirse kasa yeni fiyatı ister; askıdaki satış sürer', async () => {
    await settings({ stockTiming: 'shift_close' })
    const [k, v] = [await register(), await product('25', '10')]
    const shift = await open(k.id, '0')
    const cart = sale(v, '25', '2')
    const { uuid, lines } = cart
    expect((await post(k.id, 'park', { uuid, lines, note: 'Mavi montlu' })).status).toBe(200)
    const state = JSON.parse((await cashier.web.get(`/pos/terminal/${k.id}/state`)).text) as { parked: Array<{ uuid: string; note: string; total: string }> }
    expect(state.parked).toMatchObject([{ uuid, note: 'Mavi montlu', total: '50.00' }])
    expect((await post(k.id, 'checkout', { ...cart, lines: [{ ...lines[0], unitPrice: '20' }], payments: [{ method: 'cash', amount: '40' }] })).body.message).toContain('fiyatı değişti')
    await sell(k.id, cart)
    expect(await receipts(k.id)).toHaveLength(1)
    expect(await onHand(v)).toBe('10.000')
    expect((await close(k.id, shift.id, '50')).status).toBe(200)
    await settle()
    const done = await shiftOf(shift.id)
    expect(done, done.postError).toMatchObject({ status: 'closed' })
    expect(await onHand(v)).toBe('8.000')
    await settings({ stockTiming: 'immediate' })
  })

  it('aktarım hatası vardiyada görünür, düzeltilince yeniden denenir', async () => {
    const box = await cmd('finance.create-cashbox', { code: 'MGZ-2', name: 'Yedek kasa' })
    const [k, v] = [await register({ cashboxId: box.id }), await product('10')]
    const shift = await open(k.id, '0')
    await sell(k.id, sale(v, '10'))
    const cashbox = await ask<Doc & Record<string, unknown>>('finance.get-cashbox', { id: box.id })
    await cmd('finance.update-cashbox', { id: box.id, version: cashbox.version, code: 'MGZ-2', name: 'Yedek kasa', isActive: false })
    expect((await close(k.id, shift.id, '10')).status).toBe(200)
    await settle()
    const stuck = await shiftOf(shift.id)
    expect(stuck).toMatchObject({ status: 'closing', invoiceId: null })
    expect(stuck.postError).not.toBe('')
    expect(notices(manager.id, 'pos.shift-posting-failed').length).toBeGreaterThan(0)
    const again = await ask<Doc>('finance.get-cashbox', { id: box.id })
    await cmd('finance.update-cashbox', { id: box.id, version: again.version, code: 'MGZ-2', name: 'Yedek kasa', isActive: true })
    expect((await manager.web.post(`/pos/shifts/${shift.id}/retry`)).status).toBe(303)
    await settle()
    expect(await shiftOf(shift.id)).toMatchObject({ status: 'closed', postError: '' })
  })

  it('kayıt kuralları: yabancı para listesi, POS olmayan hesap ve açık vardiyalı kasa reddedilir', async () => {
    const eur = await cmd('product.create-pricelist', { code: 'EUR', name: 'Euro', currencyCode: 'EUR' })
    await expect(cmd('pos.create-store', { code: 'X', name: 'X', warehouseId, pricelistId: eur.id, customerId: retail, active: true })).rejects.toThrow()
    const bank = await cmd('finance.create-bank-account', { code: 'BNK-9', name: 'Vadesiz', iban: 'TR330006100519786457841326' })
    await expect(register({ cardAccountId: bank.id })).rejects.toThrow()
    await expect(register({ ecrProvider: 'olmayan' })).rejects.toThrow()
    await expect(cmd('pos.create-cashier', { storeId, userId: cashier.id, role: 'cashier' })).rejects.toThrow()
    const k = await ask<Doc & Record<string, unknown>>('pos.get-register', { id: (await register()).id })
    await open(k.id)
    await expect(cmd('pos.update-register', { id: k.id, version: k.version, code: k.code, name: k.name, storeId, cashboxId, cardAccountId: '', ecrProvider: 'test', ecrDeviceId: 'DENEME-1', active: true })).rejects.toThrow(/kapanmadan/)
  })

  it('kasiyer yalnızca mağazasının kayıtlarını görür; ekranlar ve raporlar açılır', async () => {
    const other = await employee('Baran', 'Kasiyer')
    expect(await ask<unknown[]>('pos.list-receipts', {}, other.id)).toEqual([])
    const [r] = await ask<Receipt[]>('pos.list-receipts', {}, cashier.id)
    expect((await other.web.get(`/pos/receipts/${r!.id}`)).status).toBe(404)

    const [k] = await ask<Doc[]>('pos.list-registers')
    const [shift] = await ask<Shift[]>('pos.list-shifts')
    const [card] = await ask<Doc[]>('pos.list-gift-cards')
    const pages = ['workspace', 'stores', `stores/${storeId}`, 'registers', `registers/${k!.id}`, 'registers/new', 'cashiers', `cashiers/${managerCard}`, 'shifts', `shifts/${shift!.id}`, 'receipts', `receipts/${r!.id}`, `receipts/${r!.id}/print`, 'gift-cards', `gift-cards/${card!.id}`, 'settings', 'shifts/export', 'receipts/export', `receipts?qf=shift&q=${shift!.number}`]
    for (const page of pages) {
      const response = await web.get(`/pos/${page}`)
      expect(response.status, `${page}: ${response.text.slice(0, 400)}`).toBe(200)
    }
    for (const page of ['workspace', 'terminal', `terminal/${k!.id}`, 'shifts', 'receipts', `receipts/${r!.id}`]) expect((await cashier.web.get(`/pos/${page}`)).status, page).toBe(200)
    const items = JSON.parse((await cashier.web.get(`/pos/terminal/${k!.id}/catalog`)).text) as Catalog[]
    expect(items.length).toBeGreaterThan(5)

    for (const kind of ['registers', 'hours', 'payments', 'cashiers', 'differences', 'returns', 'products']) {
      const report = await ask<{ rows: unknown[] }>('pos.run-report', { kind, from: today(), to: today() }, manager.id)
      expect(report.rows.length, kind).toBeGreaterThan(0)
      expect((await manager.web.get(`/pos/reports?kind=${kind}&from=${today()}&to=${today()}`)).status, kind).toBe(200)
      expect((await manager.web.get(`/pos/reports/export?kind=${kind}&from=${today()}&to=${today()}`)).headers.get('content-type')).toContain('text/csv')
    }
    expect((await cashier.web.get('/pos/reports')).status).toBe(403)
  })
})
