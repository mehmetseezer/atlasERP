/**
 * product modülü, ikinci dilim (Modül Kitapçığı product): vergi grubu, satış fiyat listeleri ve
 * fiyat bulma (kabul 3–4), maliyet izni (kabul 6), yaşam döngüsü, ayarlar, iç barkod, çalışma
 * alanı, içe/dışa aktarma ve ekranlar.
 */
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const CLERK = { email: 'urun@acme.test', password: 'Katalog-Sifre-26X' }

interface Detail {
  id: string
  code: string
  version: number
  lifecycle: string
  taxGroupId: string | null
  standardCost?: string | null
  variants: Array<{ id: string; code: string }>
  barcodes: Array<{ barcode: string; type: string; isPrimary: boolean }>
}
interface Tax {
  id: string
  type: string
  scope: string
  rate: { numerator: number; denominator: number }
  isActive: boolean
}
interface Resolved {
  found: boolean
  price: string
  currencyCode: string
  includesTax: boolean
  line: { net: string; tax: string; gross: string; taxRate: string }
}

describe('Ürün bilgileri · fiyat, vergi ve yaşam döngüsü', () => {
  let harness: HttpHarness
  let companyId: string
  let clerkId: string
  let vat20: Tax
  let taxGroupId: string
  let product: Detail

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'product'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Ürün sorumlusu', permissions: ['product.product.read', 'product.product.update'] },
      companyId
    )
    clerkId = (
      await harness.dispatch<{ id: string }>(
        'base.create-user.v1',
        { name: 'Ürün Sorumlusu', email: CLERK.email, password: CLERK.password, roleIds: [role.id] },
        companyId
      )
    ).id
    const taxes = await harness.query<Tax[]>('base.list-taxes.v1', {}, companyId)
    vat20 = taxes.find(
      (t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase' && t.rate.numerator * 5 === t.rate.denominator
    )!
    expect(vat20).toBeDefined()
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)

  it('vergi grubu satış ve alış vergilerini yönüne göre doğrular', async () => {
    const purchaseOnly = (await q<Tax[]>('base.list-taxes.v1', {})).find((t) => t.scope === 'purchase')
    if (purchaseOnly)
      await expect(
        run('product.create-tax-group.v1', {
          code: 'YANLIS',
          name: 'Yanlış',
          saleTaxIds: [purchaseOnly.id],
          purchaseTaxIds: [],
        })
      ).rejects.toThrow(/Geçersiz girdi/)
    const group = await run<{ id: string; code: string }>('product.create-tax-group.v1', {
      code: 'kdv20',
      name: 'KDV %20',
      saleTaxIds: [vat20.id],
      purchaseTaxIds: [vat20.id],
    })
    expect(group.code).toBe('KDV20')
    taxGroupId = group.id
    await expect(
      run('product.create-tax-group.v1', { code: 'KDV20', name: 'Kopya', saleTaxIds: [], purchaseTaxIds: [] })
    ).rejects.toThrow(/Geçersiz girdi/)
  })

  it('kategorinin varsayılan vergi grubu yeni ürüne geçer; maliyet izinle görünür (kabul 6)', async () => {
    const category = await run<{ id: string }>('product.create-category.v1', {
      code: 'ICECEK',
      name: 'İçecek',
      defaultTaxGroupId: taxGroupId,
    })
    product = await run<Detail>('product.create-product.v1', {
      code: 'SU-05',
      name: 'Su 0,5 L',
      type: 'stockable',
      uomCode: 'C62',
      categoryId: category.id,
      standardCost: '3,25',
    })
    expect(product.taxGroupId).toBe(taxGroupId)
    expect(product.standardCost).toBe('3.25')
    expect(product.lifecycle).toBe('draft')
    const seen = await q<Detail>('product.get-product-template.v1', { id: product.id }, clerkId)
    expect(seen).not.toHaveProperty('standardCost')
    // Maliyet izni olmayan kullanıcı maliyet gönderemez; gönderilmezse eski değer korunur.
    await expect(
      run(
        'product.update-product.v1',
        {
          id: product.id,
          version: seen.version,
          name: 'Su 0,5 L',
          type: 'stockable',
          uomCode: 'C62',
          standardCost: '1',
        },
        clerkId
      )
    ).rejects.toThrow()
    await run(
      'product.update-product.v1',
      { id: product.id, version: seen.version, name: 'Su 0,5 L', type: 'stockable', uomCode: 'C62', taxGroupId },
      clerkId
    )
    product = await q<Detail>('product.get-product-template.v1', { id: product.id })
    expect(product.standardCost).toBe('3.25')
  })

  it('yaşam döngüsü: taslak → etkin → satıştan kalkıyor → kullanım dışı; geçersiz geçiş reddedilir', async () => {
    await expect(
      run('product.change-lifecycle.v1', { id: product.id, version: product.version, to: 'obsolete' })
    ).rejects.toThrow()
    const variantId = product.variants[0]!.id
    expect((await q<{ sellable: boolean }>('product.get-sellable.v1', { variantId })).sellable).toBe(false)
    const active = await run<{ lifecycle: string; version: number }>('product.change-lifecycle.v1', {
      id: product.id,
      version: product.version,
      to: 'active',
    })
    expect(active.lifecycle).toBe('active')
    const sellable = await q<{ sellable: boolean; saleTaxIds: string[] }>('product.get-sellable.v1', { variantId })
    expect(sellable).toMatchObject({ sellable: true, saleTaxIds: [vat20.id] })
    product = await q<Detail>('product.get-product-template.v1', { id: product.id })
  })

  it('kademeli fiyat: 1–9 adet 100,00; 10 ve üstü 90,00; tarihi geçmiş satır yok sayılır (kabul 3)', async () => {
    const list = await run<{ id: string }>('product.create-pricelist.v1', {
      code: 'TOPTAN',
      name: 'Toptan',
      currencyCode: 'TRY',
      priority: 5,
    })
    const item = (over: Record<string, unknown>) =>
      run('product.save-pricelist-item.v1', {
        pricelistId: list.id,
        appliesTo: 'template',
        targetId: product.id,
        ...over,
      })
    await item({ price: '100' })
    await item({ price: '90', minQty: '10' })
    await item({ price: '50', minQty: '10', validFrom: '2020-01-01', validTo: '2020-12-31' })
    const variantId = product.variants[0]!.id
    const price = (qty: string) =>
      q<Resolved>('product.resolve-price.v1', { variantId, qty, date: '2026-06-01', pricelistId: list.id })
    expect((await price('5')).price).toBe('100.0000')
    const fifteen = await price('15')
    expect(fifteen).toMatchObject({ found: true, price: '90.0000', currencyCode: 'TRY', includesTax: false })
    expect(fifteen.line).toMatchObject({ net: '1350.00', tax: '270.00', gross: '1620.00' })
  })

  it('KDV dahil 120,00 fiyat %20 KDV ile 100,00 + 20,00 olarak ayrılır (kabul 4)', async () => {
    const list = await run<{ id: string }>('product.create-pricelist.v1', {
      code: 'PERAKENDE',
      name: 'Perakende',
      currencyCode: 'TRY',
      includesTax: true,
      isDefault: true,
    })
    await run('product.save-pricelist-item.v1', {
      pricelistId: list.id,
      appliesTo: 'template',
      targetId: product.id,
      price: '120',
    })
    const r = await q<Resolved>('product.resolve-price.v1', {
      variantId: product.variants[0]!.id,
      qty: '1',
      date: '2026-06-01',
      pricelistId: list.id,
    })
    expect(r.includesTax).toBe(true)
    expect(r.line).toMatchObject({ net: '100.00', tax: '20.00', gross: '120.00' })
  })

  it('kategori ve "tüm ürünler" fiyatı ürün fiyatı yokken kullanılır; varsayılan liste son çaredir', async () => {
    const other = await run<Detail>('product.create-product.v1', {
      code: 'SU-15',
      name: 'Su 1,5 L',
      type: 'stockable',
      uomCode: 'C62',
    })
    const list = await run<{ id: string }>('product.create-pricelist.v1', {
      code: 'GENEL',
      name: 'Genel',
      currencyCode: 'TRY',
      priority: 1,
    })
    await run('product.save-pricelist-item.v1', { pricelistId: list.id, appliesTo: 'all', price: '7' })
    const r = await q<Resolved>('product.resolve-price.v1', {
      variantId: other.variants[0]!.id,
      qty: '1',
      date: '2026-06-01',
    })
    expect(r).toMatchObject({ found: true, price: '7.0000' })
    // SU-05 için önceliği yüksek GENEL listesinde "tümü" satırı, ürün satırı olan listeden önce gelir.
    const own = await q<Resolved>('product.resolve-price.v1', {
      variantId: product.variants[0]!.id,
      qty: '1',
      date: '2026-06-01',
    })
    expect(own.price).toBe('7.0000')
  })

  it('iç barkod: önek + sıra + GS1 kontrol hanesi; ilk barkod birincil olur', async () => {
    const { barcode } = await run<{ barcode: string }>('product.generate-internal-barcode.v1', {
      variantId: product.variants[0]!.id,
    })
    expect(barcode).toMatch(/^200\d{10}$/)
    const digits = barcode.split('').map(Number)
    const sum = digits.slice(0, 12).reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0)
    expect((10 - (sum % 10)) % 10).toBe(digits[12])
    const detail = await q<Detail>('product.get-product-template.v1', { id: product.id })
    expect(detail.barcodes).toEqual([expect.objectContaining({ barcode, type: 'internal', isPrimary: true })])
  })

  it('ayarlar: varyant kodu kalıbı {kod} içermeli; iç barkod öneki 2xx olmalı', async () => {
    const s = await q<{ version: number; defaultUomCode: string }>('product.get-settings.v1', {})
    const base = {
      version: s.version,
      defaultUomCode: 'C62',
      phaseOutPurchase: 'block',
      priceNotifyUserIds: [],
      obsoleteNotifyUserIds: [],
    }
    await expect(
      run('product.update-settings.v1', { ...base, variantCodePattern: '{beden}', internalBarcodePrefix: '200' })
    ).rejects.toThrow(/Geçersiz girdi/)
    await expect(
      run('product.update-settings.v1', { ...base, variantCodePattern: '{kod}', internalBarcodePrefix: '300' })
    ).rejects.toThrow(/Geçersiz girdi/)
    const saved = await run<{ variantCodePattern: string }>('product.update-settings.v1', {
      ...base,
      variantCodePattern: '{kod}-{beden}-{renk}',
      internalBarcodePrefix: '210',
    })
    expect(saved.variantCodePattern).toBe('{kod}-{beden}-{renk}')
  })

  it('çalışma alanı taslak, eksik bilgili ve fiyatsız ürünleri sayar', async () => {
    const ws = await q<{
      counts: { active: number; draft: number; missing: number; unpriced: number }
      draft: Array<{ code: string }>
      missing: Array<{ code: string; missing: string[] }>
    }>('product.get-workspace.v1', {})
    expect(ws.counts.active).toBe(1)
    expect(ws.draft.map((p) => p.code)).toEqual(['SU-15'])
    expect(ws.missing.find((p) => p.code === 'SU-15')!.missing).toEqual(['Vergi grubu', 'Kategori', 'Barkod'])
    expect(ws.counts.unpriced).toBe(0)
  })

  it('içe aktarma ya hep ya hiç çalışır; hatalar satır numarasıyla döner; dışa aktarma maliyet içermez', async () => {
    const bad = await run<{ created: number; errors: Array<{ row: number; field: string }> }>(
      'product.import-products.v1',
      {
        rows: [
          { 'Ad': 'Çay 500 g', 'Tür': 'Stoklu', 'Stok birimi': 'C62', 'Vergi grubu kodu': 'KDV20' },
          { 'Ad': 'Hatalı', 'Tür': 'Bilinmeyen', 'Stok birimi': 'C62' },
        ],
      }
    )
    expect(bad.created).toBe(0)
    expect(bad.errors).toEqual([expect.objectContaining({ row: 3, field: 'Tür' })])
    const dry = await run<{ created: number; updated: number }>('product.import-products.v1', {
      rows: [
        { 'Ad': 'Çay 500 g', 'Tür': 'Stoklu', 'Stok birimi': 'C62', 'Vergi grubu kodu': 'KDV20' },
        { 'Kod': 'SU-15', 'Ad': 'Su 1,5 Litre', 'Tür': 'Stoklu', 'Stok birimi': 'C62' },
      ],
      dryRun: true,
    })
    expect(dry).toMatchObject({ created: 1, updated: 1 })
    const done = await run<{ created: number; updated: number }>('product.import-products.v1', {
      rows: [
        { 'Ad': 'Çay 500 g', 'Tür': 'Stoklu', 'Stok birimi': 'C62', 'Vergi grubu kodu': 'KDV20' },
        { 'Kod': 'SU-15', 'Ad': 'Su 1,5 Litre', 'Tür': 'Stoklu', 'Stok birimi': 'C62' },
      ],
    })
    expect(done).toMatchObject({ created: 1, updated: 1 })
    const exported = await q<{ columns: Array<{ key: string }>; rows: Array<Record<string, string>> }>(
      'product.export-products.v1',
      {}
    )
    expect(exported.columns.map((c) => c.key)).not.toContain('standard_cost')
    expect(exported.rows.find((r) => r.code === 'SU-15')!.name).toBe('Su 1,5 Litre')
    expect(exported.rows.find((r) => r.name === 'Çay 500 g')!.tax_group).toBe('KDV20')
  })

  it('formüllü fiyat başka listeden ve maliyetten hesaplanır; döngü ve yetkisiz maliyet reddedilir', async () => {
    const lists = await q<Array<{ id: string; code: string }>>('product.list-pricelists.v1', {})
    const wholesale = lists.find((l) => l.code === 'TOPTAN')!.id
    const dealer = (await run<{ id: string }>('product.create-pricelist.v1', { code: 'BAYI', name: 'Bayi', currencyCode: 'TRY', priority: 50, includesTax: true })).id
    const rule = { pricelistId: dealer, appliesTo: 'template', targetId: product.id }
    const saved = await run<{ formula: string; price: string }>('product.save-pricelist-item.v1', {
      ...rule,
      basis: 'list',
      basePricelistId: wholesale,
      percent: '-10',
      roundTo: '0.5',
    })
    expect(saved).toMatchObject({ price: '', formula: 'Toptan − %10 · 0,5 katına yuvarlanır' })
    const price = (qty: string) =>
      q<Resolved>('product.resolve-price.v1', { variantId: product.variants[0]!.id, qty, date: '2026-06-01', pricelistId: dealer })
    // 100 × 1,20 KDV × 0,90 = 108; 10 adette kaynak kademesi 90 → 97,20 → 97,00
    expect(await price('1')).toMatchObject({ price: '108.0000', includesTax: true })
    expect((await price('10')).price).toBe('97.0000')
    await expect(
      run('product.save-pricelist-item.v1', { pricelistId: wholesale, appliesTo: 'all', basis: 'list', basePricelistId: dealer })
    ).rejects.toThrow(/Geçersiz girdi/)
    await expect(run('product.save-pricelist-item.v1', { ...rule, minQty: '5', basis: 'cost', percent: '20' }, clerkId)).rejects.toThrow()
    // Maliyet 3,25 × 1,20 KDV × 1,20 = 4,68
    await run('product.save-pricelist-item.v1', { ...rule, minQty: '100', basis: 'cost', percent: '20' })
    expect((await price('100')).price).toBe('4.6800')
    const catalog = await q<Array<{ code: string; prices: Array<{ price: string }> }>>('product.list-sale-catalog.v1', { pricelistId: dealer, date: '2026-06-01' })
    expect(catalog.find((c) => c.code === 'SU-05')!.prices[0]!.price).toBe('108.0000')
  })

  it('toplu fiyat güncelleme önizlenir; tarihle uygulanınca eski fiyat bir gün önce biter', async () => {
    const brand = await run<{ id: string }>('product.create-brand.v1', { name: 'Pınar' })
    const card = await q<Detail & { name: string; type: string; uomCode: string; categoryId: string }>('product.get-product-template.v1', { id: product.id })
    await run('product.update-product.v1', {
      id: card.id,
      version: card.version,
      name: card.name,
      type: card.type,
      uomCode: card.uomCode,
      categoryId: card.categoryId,
      taxGroupId,
      standardCost: '3.25',
      brandId: brand.id,
    })
    await expect(run('product.delete-brand.v1', { id: brand.id })).rejects.toThrow(/kullanılıyor/)
    const wholesale = (await q<Array<{ id: string; code: string }>>('product.list-pricelists.v1', {})).find((l) => l.code === 'TOPTAN')!.id
    const input = { pricelistId: wholesale, brandId: brand.id, mode: 'percent', value: '10', roundTo: '1', validFrom: '2026-07-01' }
    const preview = await q<{ rows: Array<{ oldPrice: string; newPrice: string }>; stamp: string }>('product.preview-price-update.v1', input)
    expect(preview.rows.map((r) => [r.oldPrice, r.newPrice])).toEqual([
      ['100.0000', '110.0000'],
      ['90.0000', '99.0000'],
    ])
    await expect(run('product.apply-price-update.v1', { ...input, stamp: 'eski' })).rejects.toThrow(/önizlemeden sonra/)
    expect(await run('product.apply-price-update.v1', { ...input, stamp: preview.stamp })).toEqual({ updated: 2 })
    const at = async (date: string) =>
      (await q<Resolved>('product.resolve-price.v1', { variantId: product.variants[0]!.id, qty: '1', date, pricelistId: wholesale })).price
    expect([await at('2026-06-30'), await at('2026-07-01')]).toEqual(['100.0000', '110.0000'])
    await expect(q('product.preview-price-update.v1', { ...input, value: '0' })).rejects.toThrow(/Geçersiz/)
    const below = await q<{ rows: unknown[]; negative: string[] }>('product.preview-price-update.v1', { ...input, mode: 'amount', value: '-500' })
    expect(below).toMatchObject({ rows: [], negative: [expect.stringContaining('SU-05'), expect.stringContaining('SU-05')] })
  })

  it('görsel yüklenir, gösterilir, kapak yapılır ve kaldırılır; başka tür dosya reddedilir', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const card = `/product/products/${product.id}`
    const png = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#2266aa' } }).png().toBuffer()
    expect((await client.upload(`${card}/images`, {}, ...['on.png', 'arka.png'].map((name) => ({ field: 'image', name, content: png })))).status).toBe(303)
    expect((await client.upload(`${card}/images`, {}, { field: 'image', name: 'kotu.png', content: new Uint8Array([1, 2, 3]) })).text).toContain('kotu.png: Resim açılamadı')
    expect((await client.upload(`${card}/images`, {}, { field: 'image', name: 'liste.pdf', content: png })).text).toContain('PNG, JPG, WEBP ya da GIF olmalı')
    const images = () => q<Array<{ id: string; name: string }>>('product.list-images.v1', { templateId: product.id })
    const [front, back] = await images()
    expect([front!.name, back!.name]).toEqual(['on.png', 'arka.png'])
    expect((await client.get(card)).text).toContain(`/product/images/${front!.id}`)
    const shown = await client.get(`/product/images/${front!.id}`)
    expect(shown.status).toBe(200)
    expect(shown.headers.get('content-type')).toContain('image/png')
    const small = `/product/images/${front!.id}?size=small`
    expect((await client.get(small)).headers.get('content-type')).toContain('image/webp')
    expect((await client.get('/product/products')).text).toContain(small)
    expect((await client.post(`${card}/images/${back!.id}/first`)).status).toBe(303)
    expect((await images()).map((i) => i.name)).toEqual(['arka.png', 'on.png'])
    expect((await client.post(`${card}/images/${front!.id}/delete`)).status).toBe(303)
    expect((await images()).map((i) => i.name)).toEqual(['arka.png'])
    expect((await client.get(`/product/images/${front!.id}`)).status).toBe(404)
  })

  it('toplu güncelleme ve marka ekranları açılır', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const wholesale = (await q<Array<{ id: string; code: string }>>('product.list-pricelists.v1', {})).find((l) => l.code === 'TOPTAN')!.id
    expect((await client.get('/product/price-update')).text).toContain('Fiyat listesi')
    const page = await client.get(`/product/price-update?pricelistId=${wholesale}&mode=percent&value=5&roundTo=`)
    expect(page.text).toContain('fiyatı güncelle')
    const bad = await client.get(`/product/price-update?pricelistId=${wholesale}&mode=percent&value=abc`)
    expect(bad.status).toBe(200)
    expect(bad.text).toContain('en çok 4 ondalık')
    expect((await client.get('/product/brands')).text).toContain('Pınar')
    expect((await client.get('/product/products')).text).toContain('Pınar')
    expect((await client.get(`/product/pricelists/${wholesale}`)).text).toContain('Fiyatın kaynağı')
  })

  it('ürün silinir; varyant, barkod ve ürüne özel fiyat satırları da silinir', async () => {
    const temp = await run<Detail>('product.create-product.v1', {
      code: 'SIL-1',
      name: 'Silinecek',
      type: 'consumable',
      uomCode: 'C62',
    })
    await run('product.generate-internal-barcode.v1', { variantId: temp.variants[0]!.id })
    const list = (await q<Array<{ id: string; code: string }>>('product.list-pricelists.v1', {})).find(
      (l) => l.code === 'TOPTAN'
    )!
    await run('product.save-pricelist-item.v1', {
      pricelistId: list.id,
      appliesTo: 'template',
      targetId: temp.id,
      price: '5',
    })
    await expect(run('product.delete-product.v1', { id: temp.id }, clerkId)).rejects.toThrow()
    await run('product.delete-product.v1', { id: temp.id })
    await expect(q('product.get-product-template.v1', { id: temp.id })).rejects.toThrow(/bulunamadı/)
    const detail = await q<{ items: Array<{ targetId: string | null }> }>('product.get-pricelist.v1', { id: list.id })
    expect(detail.items.some((i) => i.targetId === temp.id)).toBe(false)
  })

  it('ekranlar açılır: çalışma alanı, fiyat listeleri, vergi grupları, ayarlar, içe aktarma, kart', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    expect((await client.get('/product/workspace')).text).toContain('Fiyatı olmayan')
    const lists = await client.get('/product/pricelists')
    expect(lists.status).toBe(200)
    expect(lists.text).toContain('Perakende')
    expect((await client.get('/product/pricelists/new')).status).toBe(200)
    expect((await client.get('/product/tax-groups')).text).toContain('KDV %20')
    expect((await client.get('/product/tax-groups/new')).status).toBe(200)
    expect((await client.get('/product/settings')).text).toContain('Varyant kodu kalıbı')
    expect((await client.get('/product/products/import')).status).toBe(200)
    const csv = await client.get('/product/products/export')
    expect(csv.status).toBe(200)
    expect(csv.text).toContain('SU-05')
    const card = await client.get(`/product/products/${product.id}`)
    expect(card.text).toContain('Satış fiyatları')
    expect(card.text).toContain('Standart maliyet')
    expect(card.text).toContain('Satıştan kaldır')
    expect((await client.get(`/product/products/${product.id}/delete`)).text).toContain('Kalıcı olarak sil')

    const clerk = harness.client()
    expect((await clerk.login(CLERK.email, CLERK.password)).status).toBe(303)
    const limited = await clerk.get(`/product/products/${product.id}`)
    expect(limited.status).toBe(200)
    expect(limited.text).not.toContain('Standart maliyet')
    expect(limited.text).not.toContain('Satış fiyatları')
  })
})
