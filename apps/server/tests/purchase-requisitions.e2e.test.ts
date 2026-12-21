/**
 * purchase modülü, üçüncü dilim (Modül Kitapçığı 15): satın alma talebi durum makinesi (15.5),
 * onay motoru ve onay izni (iş kuralı 2), kayıt kuralı "kendi talepleri", talepten tedarikçiye göre
 * taslak siparişe aktarma ve iptal edilen siparişte satırların serbest kalması; ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Line {
  id: string
  variantId: string | null
  description: string
  qty: string
  uomCode: string
  orderId: string | null
  orderNo: string
}
interface Requisition {
  id: string
  number: string
  status: string
  version: number
  requestedBy: string | null
  estimatedTotal: string
  approvalRequestId: string | null
  decisionNote: string
  lines: Line[]
}
interface Order {
  id: string
  number: string
  status: string
  version: number
  supplierId: string
  lines: Array<{ id: string; variantId: string; qtyOrdered: string; unitPrice: string; priceSource: string; requisitionLineId: string | null }>
}

describe('Satın alma · talep ve siparişe aktarma', () => {
  let harness: HttpHarness
  let companyId: string
  let adminId: string
  let employeeId: string
  let variantA: string
  let variantB: string
  let supplier1: string
  let supplier2: string

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const get = (id: string, as?: string) => q<Requisition>('purchase.get-requisition.v1', { id }, as)
  const create = (lines: unknown[], as?: string, over: Record<string, unknown> = {}) =>
    run<Requisition>('purchase.create-requisition.v1', { reason: 'Üretim ihtiyacı', lines, ...over }, as)
  const submit = (r: Requisition, as?: string) =>
    run<Requisition>('purchase.submit-requisition.v1', { id: r.id, version: r.version }, as)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'purchase'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    adminId = (await q<Array<{ id: string; email: string }>>('base.list-users.v1', {})).find((u) => u.email === ADMIN.email)!.id
    const taxes = await q<
      Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>
    >('base.list-taxes.v1', {})
    const vat20 = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'sale' && t.rate.numerator * 5 === t.rate.denominator)!
    const group = await run<{ id: string }>('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat20.id], purchaseTaxIds: [vat20.id] })
    const product = async (code: string) => {
      const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
        code,
        name: `Ürün ${code}`,
        type: 'stockable',
        uomCode: 'C62',
        taxGroupId: group.id,
      })
      await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
      return p.variants[0]!.id
    }
    variantA = await product('A-01')
    variantB = await product('B-01')
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    const partner = async (name: string, taxNumber: string) =>
      (await run<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'TR', taxNumber, taxOfficeId, roles: ['supplier'] })).id
    supplier1 = await partner('Birinci Tedarik A.Ş.', '1234567808')
    supplier2 = await partner('İkinci Tedarik Ltd.', '1234578925')
    await run('purchase.create-supplier-price.v1', { supplierId: supplier1, variantId: variantA, unitPrice: '12', currencyCode: 'TRY' })
    const role = await run<{ id: string }>('base.create-role.v1', {
      name: 'Talep eden',
      permissions: ['purchase.requisition.read', 'purchase.requisition.create', 'purchase.requisition.update', 'purchase.requisition.submit', 'product.product.read', 'contacts.partner.read', 'base.approval.read'],
    })
    employeeId = (
      await run<{ id: string }>('base.create-user.v1', { name: 'Üretim Şefi', email: 'sef@acme.test', password: 'Katalog-Sifre-26X', roleIds: [role.id] })
    ).id
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('çalışan talebi onaylayıcıyı bekler; kendi talebini göremeyen yok, başkasınınkini göremez', async () => {
    const r = await create(
      [
        { variantId: variantA, qty: '10', estimatedPrice: '12,50', suggestedSupplierId: supplier1 },
        { description: 'Özel kalıp işçiliği', qty: '1', estimatedPrice: '400' },
      ],
      employeeId
    )
    expect(r.status).toBe('draft')
    expect(r.requestedBy).toBe(employeeId)
    expect(r.estimatedTotal).toBe('525.00')
    expect(r.lines[0]).toMatchObject({ description: 'Ürün A-01', uomCode: 'C62' })
    expect(r.lines[1]).toMatchObject({ variantId: null, uomCode: 'C62' })
    // Katalog dışı satırda açıklama zorunlu.
    await expect(create([{ qty: '1' }], employeeId)).rejects.toThrow(/Geçersiz girdi/)

    const submitted = await submit(r, employeeId)
    expect(submitted.status).toBe('submitted')
    expect(submitted.approvalRequestId).toBeNull()
    // Kayıt kuralı: yönetici talebi görür, çalışan başkasının talebini göremez.
    const own = await create([{ variantId: variantB, qty: '1' }])
    await expect(get(own.id, employeeId)).rejects.toThrow(/görme yetkiniz yok/)
    expect((await q<Requisition[]>('purchase.list-requisitions.v1', {}, employeeId)).map((x) => x.id)).toEqual([r.id])
    expect((await q<Requisition[]>('purchase.list-requisitions.v1', { awaitingDecision: true })).map((x) => x.id)).toEqual([r.id])

    // Çalışan onaylayamaz; yönetici reddeder (gerekçe zorunlu), çalışan düzeltip yeniden gönderir.
    await expect(run('purchase.approve-requisition.v1', { id: r.id, version: submitted.version }, employeeId)).rejects.toThrow()
    await expect(run('purchase.reject-requisition.v1', { id: r.id, version: submitted.version })).rejects.toThrow(/Geçersiz girdi/)
    const rejected = await run<Requisition>('purchase.reject-requisition.v1', { id: r.id, version: submitted.version, note: 'Miktar fazla' })
    expect(rejected).toMatchObject({ status: 'rejected', decisionNote: 'Miktar fazla' })
    const fixed = await run<Requisition>(
      'purchase.update-requisition.v1',
      {
        id: r.id,
        version: rejected.version,
        reason: 'Üretim ihtiyacı',
        lines: [
          { variantId: variantA, qty: '8', estimatedPrice: '12,50', suggestedSupplierId: supplier1 },
          { description: 'Özel kalıp işçiliği', qty: '1', estimatedPrice: '400', suggestedSupplierId: supplier2 },
        ],
      },
      employeeId
    )
    expect(fixed.status).toBe('draft')
    const again = await submit(fixed, employeeId)
    const approved = await run<Requisition>('purchase.approve-requisition.v1', { id: r.id, version: again.version })
    expect(approved.status).toBe('approved')
    expect((await harness.drainOutbox()).dead).toBe(0)
  })

  it('onay kuralı varsa talep base onay motoruna düşer; onay olayıyla onaylanır (iş kuralı 2)', async () => {
    await run('base.create-approval-rule.v1', {
      name: 'Talep 1000 TL üstü',
      documentType: 'purchase.requisition',
      priority: 10,
      minAmount: '1000',
      currency: 'TRY',
      steps: [{ approverType: 'user', approverId: adminId }],
    })
    const r = await create([{ variantId: variantB, qty: '100', estimatedPrice: '20' }], employeeId)
    const submitted = await submit(r, employeeId)
    expect(submitted.status).toBe('submitted')
    expect(submitted.approvalRequestId).toBeTruthy()
    // Kural varken doğrudan onay komutu reddedilir.
    await expect(run('purchase.approve-requisition.v1', { id: r.id, version: submitted.version })).rejects.toThrow(/onay talebi/)
    await run('base.approve-request.v1', { id: submitted.approvalRequestId }, adminId)
    expect((await harness.drainOutbox()).dead).toBe(0)
    expect((await get(r.id)).status).toBe('approved')

    // Kural tutarının altındaki talebi onay izni olan kullanıcı gönderince doğrudan onaylanır.
    const small = await submit(await create([{ variantId: variantB, qty: '1', estimatedPrice: '20' }]))
    expect(small.status).toBe('approved')
  })

  it('onaylı talep tedarikçiye göre taslak siparişlere aktarılır; iptal edilen siparişin satırları serbest kalır', async () => {
    const r = await submit(
      await create([
        { variantId: variantA, qty: '10', estimatedPrice: '11', suggestedSupplierId: supplier1 },
        { variantId: variantB, qty: '5', estimatedPrice: '20', suggestedSupplierId: supplier2 },
        { description: 'Montaj aparatı', qty: '2', estimatedPrice: '50' },
      ])
    )
    expect(r.status).toBe('approved')
    const [l1, l2, l3] = r.lines
    // Katalog dışı satır ürün seçilmeden aktarılamaz.
    await expect(
      run('purchase.convert-requisition.v1', { id: r.id, version: r.version, lines: [{ lineId: l3!.id, supplierId: supplier2 }] })
    ).rejects.toThrow(/Geçersiz girdi/)
    const result = await run<{ orders: Array<{ id: string; number: string; supplierId: string }>; requisition: Requisition }>(
      'purchase.convert-requisition.v1',
      {
        id: r.id,
        version: r.version,
        lines: [{ lineId: l1!.id }, { lineId: l2!.id }, { lineId: l3!.id, supplierId: supplier2, variantId: variantB }],
      }
    )
    expect(result.orders).toHaveLength(2)
    expect(result.requisition.status).toBe('done')
    const o1 = await q<Order>('purchase.get-order.v1', { id: result.orders.find((o) => o.supplierId === supplier1)!.id })
    expect(o1.status).toBe('draft')
    // Tedarikçi fiyatı tahmini fiyattan önce gelir.
    expect(o1.lines[0]).toMatchObject({ qtyOrdered: '10', unitPrice: '12.0000', priceSource: 'supplier_price', requisitionLineId: l1!.id })
    const o2 = await q<Order>('purchase.get-order.v1', { id: result.orders.find((o) => o.supplierId === supplier2)!.id })
    expect(o2.lines).toHaveLength(2)
    // Fiyat bulunamayınca talepteki tahmini fiyat kullanılır.
    expect(o2.lines[0]).toMatchObject({ unitPrice: '20.0000', priceSource: 'manual' })
    expect(result.requisition.lines.every((l) => l.orderNo)).toBe(true)
    // Aktarılmış talep iptal edilemez.
    await expect(run('purchase.cancel-requisition.v1', { id: r.id, version: result.requisition.version })).rejects.toThrow(/iptal edilemez/)

    await run('purchase.cancel-order.v1', { id: o2.id, version: o2.version, reason: 'Tedarikçi değişecek' })
    const after = await get(r.id)
    expect(after.status).toBe('in_progress')
    expect(after.lines.filter((l) => !l.orderId).map((l) => l.id).sort()).toEqual([l2!.id, l3!.id].sort())
    // Taslak sipariş silinince de satırlar serbest kalır.
    await run('purchase.delete-order.v1', { id: o1.id })
    expect((await get(r.id)).status).toBe('approved')
  })

  it('ekranlar: liste, yeni talep formu, kayıt, aktarma ve çalışma alanı', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const created = await client.request('POST', '/purchase/requisitions', {
      form: {
        _csrf: client.csrfToken,
        reason: 'Ofis malzemesi',
        department: 'İdari işler',
        lineCount: '2',
        l0_variantId: variantA,
        l0_qty: '3',
        l0_suggestedSupplierId: supplier1,
        l1_description: 'Toner',
        l1_qty: '2',
        l1_estimatedPrice: '300',
      },
    })
    expect(created.status).toBe(303)
    const id = /\/purchase\/requisitions\/([^/?]+)/.exec(created.headers.get('location')!)![1]!
    const doc = await get(id)
    expect(doc.lines).toHaveLength(2)
    const page = await client.request('GET', `/purchase/requisitions/${id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain(doc.number)
    expect(page.text).toContain('Onaya gönder')
    const sent = await client.request('POST', `/purchase/requisitions/${id}/actions/submit`, { form: { _csrf: client.csrfToken, version: String(doc.version) } })
    expect(sent.status).toBe(303)
    // 1000 TL kuralının altında (600 TL) ve gönderenin onay izni var: doğrudan onaylanır.
    expect((await get(id)).status).toBe('approved')
    const approvedPage = await client.request('GET', `/purchase/requisitions/${id}`)
    expect(approvedPage.text).toContain('Siparişe aktar')
    const lines = (await get(id)).lines
    const converted = await client.request('POST', `/purchase/requisitions/${id}/actions/convert`, {
      form: {
        _csrf: client.csrfToken,
        version: String((await get(id)).version),
        [`c_${lines[0]!.id}`]: 'true',
        [`s_${lines[0]!.id}`]: supplier1,
      },
    })
    expect(converted.status).toBe(303)
    expect(converted.headers.get('location')).toContain('saved=convert')
    expect((await get(id)).status).toBe('in_progress')
    for (const path of ['/purchase/requisitions', '/purchase/requisitions/new', '/purchase/requisitions?status=to-order', '/purchase/workspace', `/purchase/requisitions/${id}/delete`]) {
      const res = await client.request('GET', path)
      expect(res.status, path).toBe(200)
      expect(res.text, path).not.toContain('@!component')
    }
    expect((await client.request('GET', '/purchase/workspace')).text).toContain('Siparişe aktarılacak talepler')
  })
})
