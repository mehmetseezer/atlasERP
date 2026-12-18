/**
 * product modülü, birinci dilim (Modül Kitapçığı product): ürün kartı, kategori, özellik,
 * varyant üretimi (kabul 1), barkod doğrulama ve tekillik (kabul 2), birim çevrimi (kural 3),
 * diğer modüllerin sözleşmeleri ve ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Variant {
  id: string
  code: string
  nameSuffix: string
  isActive: boolean
  version: number
}
interface Detail {
  id: string
  code: string
  version: number
  type: string
  variantCount: number
  saleUomCode: string
  attributes: Array<{ attributeId: string; valueIds: string[] }>
  variants: Variant[]
  barcodes: Array<{ id: string; barcode: string; isPrimary: boolean; variantId: string }>
  conversions: Array<{ id: string; fromUomCode: string; toUomCode: string; factor: string }>
  convertibleUnits: string[]
}
interface Attribute {
  id: string
  name: string
  values: Array<{ id: string; code: string; name: string }>
}

describe('Ürün bilgileri', () => {
  let harness: HttpHarness
  let companyId: string
  let color: Attribute
  let size: Attribute
  let tshirt: Detail

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'product'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)

  it('ürün kodunu seriden verir; özelliksiz ürünün tek varyantı aynı kodu taşır', async () => {
    const p = await run<Detail>('product.create-product.v1', { name: 'Vida M6', type: 'stockable', uomCode: 'C62' })
    expect(p.code).toBe('UR-000001')
    expect(p.variants).toHaveLength(1)
    expect(p.variants[0]!.code).toBe('UR-000001')
    await expect(
      run('product.create-product.v1', { code: 'UR-000001', name: 'Kopya', type: 'stockable', uomCode: 'C62' })
    ).rejects.toThrow(/Geçersiz girdi/)
  })

  it('takip türü yalnızca stoklu üründe seçilir (kural 4)', async () => {
    await expect(
      run('product.create-product.v1', { name: 'Kurulum', type: 'service', uomCode: 'C62', tracking: 'serial' })
    ).rejects.toThrow(/Geçersiz girdi/)
  })

  it('kategori ağacı yol olarak gösterilir; döngü kurulamaz', async () => {
    const giyim = await run<{ id: string; version: number }>('product.create-category.v1', {
      code: 'GIYIM',
      name: 'Giyim',
    })
    const ust = await run<{ id: string; path: string }>('product.create-category.v1', {
      code: 'UST',
      name: 'Üst giyim',
      parentId: giyim.id,
    })
    expect(ust.path).toBe('Giyim / Üst giyim')
    await expect(
      run('product.update-category.v1', {
        id: giyim.id,
        version: giyim.version,
        code: 'GIYIM',
        name: 'Giyim',
        parentId: ust.id,
      })
    ).rejects.toThrow(/Geçersiz girdi/)
  })

  it('3 renk × 4 beden seçilir, 10 kombinasyon üretilir (kabul 1)', async () => {
    color = await run<Attribute>('product.create-attribute.v1', {
      name: 'Renk',
      display: 'color',
      sequence: 1,
      values: [
        { code: 'KRM', name: 'Kırmızı', colorHex: '#C50F1F' },
        { code: 'MAV', name: 'Mavi', colorHex: '#0F6CBD' },
        { code: 'SYH', name: 'Siyah', colorHex: '#242424' },
      ],
    })
    size = await run<Attribute>('product.create-attribute.v1', {
      name: 'Beden',
      sequence: 2,
      values: ['S', 'M', 'L', 'XL'].map((c) => ({ code: c, name: c })),
    })
    const created = await run<Detail>('product.create-product.v1', {
      code: 'TSHIRT',
      name: 'Basic tişört',
      type: 'stockable',
      uomCode: 'C62',
    })
    const withLines = await run<Detail>('product.set-product-attributes.v1', {
      templateId: created.id,
      lines: [
        { attributeId: color.id, valueIds: color.values.map((v) => v.id) },
        { attributeId: size.id, valueIds: size.values.map((v) => v.id) },
      ],
    })
    expect(withLines.attributes).toHaveLength(2)
    const all = color.values.flatMap((c) => size.values.map((s) => [s.id, c.id]))
    expect(all).toHaveLength(12)
    // Kırmızı-XL ve Siyah-S üretilmez.
    const skip = (ids: string[]) =>
      (ids.includes(color.values[0]!.id) && ids.includes(size.values[3]!.id)) ||
      (ids.includes(color.values[2]!.id) && ids.includes(size.values[0]!.id))
    const result = await run<{ created: number; product: Detail }>('product.generate-variants.v1', {
      templateId: created.id,
      combinations: all.filter((ids) => !skip(ids)),
    })
    expect(result.created).toBe(10)
    tshirt = result.product
    const active = tshirt.variants.filter((v) => v.isActive)
    expect(active).toHaveLength(10)
    expect(active.map((v) => v.code)).toContain('TSHIRT-KRM-M')
    expect(active.find((v) => v.code === 'TSHIRT-MAV-L')!.nameSuffix).toBe('Mavi, L')
    // Özelliksiz dönemden kalan tek varyant pasife alındı.
    expect(tshirt.variants.find((v) => v.code === 'TSHIRT')!.isActive).toBe(false)
    // Aynı kombinasyonlar tekrar gönderilirse yeni varyant açılmaz.
    const again = await run<{ created: number }>('product.generate-variants.v1', {
      templateId: created.id,
      combinations: all,
    })
    expect(again.created).toBe(2)
  })

  it('varyantı üretilmiş değer üründen ve özellikten çıkarılamaz (kural 5)', async () => {
    await expect(
      run('product.set-product-attributes.v1', {
        templateId: tshirt.id,
        lines: [
          { attributeId: color.id, valueIds: [color.values[0]!.id] },
          { attributeId: size.id, valueIds: size.values.map((v) => v.id) },
        ],
      })
    ).rejects.toThrow(/Bu değerlerle üretilmiş varyant var/)
    const fresh = (await q<Attribute[]>('product.list-attributes.v1', {})).find((a) => a.id === color.id)!
    await expect(
      run('product.update-attribute.v1', {
        id: color.id,
        version: 1,
        name: 'Renk',
        values: fresh.values.slice(1).map((v) => ({ id: v.id, code: v.code, name: v.name })),
      })
    ).rejects.toThrow(/değeri bir üründe kullanılıyor/)
  })

  it('hatalı EAN-13 reddedilir; aynı barkod ikinci üründe kullanılamaz (kabul 2)', async () => {
    const variant = tshirt.variants.find((v) => v.code === 'TSHIRT-KRM-M')!
    await expect(
      run('product.save-barcode.v1', { variantId: variant.id, barcode: '5901234123458', type: 'ean13' })
    ).rejects.toThrow(/Geçersiz girdi/)
    const saved = await run<{ isPrimary: boolean }>('product.save-barcode.v1', {
      variantId: variant.id,
      barcode: '5901234123457',
      type: 'ean13',
    })
    expect(saved.isPrimary).toBe(true)
    const other = tshirt.variants.find((v) => v.code === 'TSHIRT-MAV-M')!
    await expect(
      run('product.save-barcode.v1', { variantId: other.id, barcode: '5901234123457', type: 'ean13' })
    ).rejects.toThrow(/Bu barkod başka bir üründe kayıtlı: TSHIRT-KRM-M/)
    const found = await q<{ product: { code: string }; qty: string }>('product.get-product-by-barcode.v1', {
      barcode: '5901234123457',
    })
    expect(found.product.code).toBe('TSHIRT-KRM-M')
    expect(found.qty).toBe('1')
  })

  it('koli çevrimi olmadan satış birimi koli olamaz; çevrimle miktar çevrilir (kural 3)', async () => {
    const p = await run<Detail>('product.create-product.v1', {
      code: 'SU-05',
      name: 'Su 0,5 lt',
      type: 'stockable',
      uomCode: 'C62',
      weight: '0,52',
    })
    await expect(
      run('product.update-product.v1', {
        id: p.id,
        version: p.version,
        name: p.code,
        type: 'stockable',
        uomCode: 'C62',
        saleUomCode: 'CT',
      })
    ).rejects.toThrow(/Geçersiz girdi/)
    await run('product.save-uom-conversion.v1', { templateId: p.id, fromUomCode: 'CT', toUomCode: 'C62', factor: '12' })
    const detail = await q<Detail>('product.get-product-template.v1', { id: p.id })
    expect(detail.convertibleUnits).toContain('CT')
    const updated = await run<Detail>('product.update-product.v1', {
      id: p.id,
      version: detail.version,
      name: 'Su 0,5 lt',
      type: 'stockable',
      uomCode: 'C62',
      saleUomCode: 'CT',
    })
    expect(updated.saleUomCode).toBe('CT')
    const variantId = updated.variants[0]!.id
    const toPieces = await q<{ quantity: string }>('product.convert-product-quantity.v1', {
      variantId,
      quantity: '3',
      from: 'CT',
      to: 'C62',
    })
    expect(toPieces.quantity).toBe('36')
    // Satış birimi koliyken çevrim kaldırılamaz.
    await expect(run('product.remove-uom-conversion.v1', { id: updated.conversions[0]!.id })).rejects.toThrow(
      /CT birimi stok birimine çevrilemez/
    )
    // Aynı iki birim için ikinci çevrim açılmaz; ters yönde girilen çevrim mevcut olanın yerine geçer.
    await run('product.save-uom-conversion.v1', {
      templateId: p.id,
      fromUomCode: 'C62',
      toUomCode: 'CT',
      factor: '0,1',
    })
    const replaced = await q<Detail>('product.get-product-template.v1', { id: p.id })
    expect(replaced.conversions).toEqual([
      expect.objectContaining({ fromUomCode: 'C62', toUomCode: 'CT', factor: '0.1' }),
    ])
    // kg ↔ g aynı kategoride kendiliğinden çevrilir.
    const flour = await run<Detail>('product.create-product.v1', {
      code: 'UN',
      name: 'Un',
      type: 'stockable',
      uomCode: 'KGM',
      saleUomCode: 'GRM',
    })
    const grams = await q<{ quantity: string }>('product.convert-product-quantity.v1', {
      variantId: flour.variants[0]!.id,
      quantity: '1,25',
      from: 'KGM',
      to: 'GRM',
    })
    expect(grams.quantity).toBe('1250.00')
  })

  it('diğer modüller için sözleşmeler: GetProduct ve FindProducts', async () => {
    // Taslak ürün satış ve satın almada aranmaz (Durum makinesi); etkinleştirilince bulunur.
    expect(await q<unknown[]>('product.find-products.v1', { search: 'tshirt-krm', sellable: true })).toEqual([])
    const current = await q<Detail>('product.get-product-template.v1', { id: tshirt.id })
    await run('product.change-lifecycle.v1', { id: tshirt.id, version: current.version, to: 'active' })
    const [hit] = await q<Array<{ variantId: string; code: string; name: string }>>('product.find-products.v1', {
      search: 'tshirt-krm',
      sellable: true,
    })
    expect(hit!.code).toMatch(/^TSHIRT-KRM-/)
    const byBarcode = await q<Array<{ code: string }>>('product.find-products.v1', { search: '590123' })
    expect(byBarcode.map((p) => p.code)).toEqual(['TSHIRT-KRM-M'])
    const info = await q<{ name: string; uomCode: string; weight: string | null }>('product.get-product.v1', {
      variantId: hit!.variantId,
    })
    expect(info.name).toMatch(/^Basic tişört \(Kırmızı, /)
    expect(info.uomCode).toBe('C62')
  })

  it('ekranlar açılır: listeler, kart, varyant, kategori ve özellik', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    const list = await client.get('/product/products')
    expect(list.status).toBe(200)
    expect(list.text).toContain('Basic tişört')
    expect((await client.get('/product/services')).status).toBe(200)
    expect((await client.get('/product/products/new')).status).toBe(200)
    const card = await client.get(`/product/products/${tshirt.id}`)
    expect(card.status).toBe(200)
    expect(card.text).toContain('Varyantlar')
    expect(card.text).toContain('TSHIRT-MAV-L')
    expect(card.text).toContain('Birim çevrimleri')
    const variants = await client.get('/product/variants')
    expect(variants.text).toContain('TSHIRT-SYH-XL')
    expect((await client.get(`/product/variants/${tshirt.variants[0]!.id}`)).status).toBe(200)
    expect((await client.get('/product/categories')).text).toContain('Giyim / Üst giyim')
    expect((await client.get('/product/attributes')).text).toContain('Kırmızı')
    expect((await client.get(`/product/attributes/${color.id}`)).text).toContain('KRM=Kırmızı=#C50F1F')

    // Formdan hatalı barkod: kart bölüm hatasıyla yeniden çizilir.
    const bad = await client.post(`/product/products/${tshirt.id}/barcodes`, {
      variantId: tshirt.variants.find((v) => v.code === 'TSHIRT-MAV-M')!.id,
      barcode: '5901234123457',
      type: 'ean13',
    })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('Barkodun kayıtlı olduğu varyantı aç')

    // Formdan yeni ürün.
    await client.get('/product/products/new')
    const created = await client.post('/product/products', {
      name: 'Kalem',
      type: 'stockable',
      uomCode: 'C62',
      tracking: 'none',
      canBeSold: 'true',
      canBePurchased: 'true',
    })
    expect(created.status).toBe(303)
  })
})
