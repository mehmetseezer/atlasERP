/** Ürünler, fiyat listeleri ve depolar. Hammadde, yarı mamul, mamul, ticari mal, hizmet ve yedek parça örnekleri vardır. */
import * as product from '@atlas/addon-product/contracts'
import * as stock from '@atlas/addon-stock/contracts'
import type { World } from '../world.ts'
import type { Company } from './company.ts'

export type ProductKey =
  | 'sunta' | 'ayak' | 'vida' | 'ray' | 'kenar'
  | 'tabla' | 'masa' | 'toplanti' | 'keson' | 'dolap'
  | 'koltukSiyah' | 'koltukGri' | 'lamba' | 'organizer' | 'temizleyici'
  | 'kurulum' | 'tasarim' | 'nakliye' | 'boya'
  | 'bicak' | 'rulman'
/** Değer varyant kimliğidir; belgeler varyantla çalışır. */
export type Variants = Readonly<Record<ProductKey, string>>

export interface Catalog {
  readonly variants: Variants
  /** Ürün kartı (şablon) kimlikleri */
  readonly templates: Readonly<Record<ProductKey, string>>
  readonly categories: Readonly<Record<'HAM' | 'MAMUL' | 'TICARI' | 'HIZMET' | 'YEDEK', string>>
  readonly lists: { readonly general: string; readonly dealer: string; readonly store: string; readonly export: string }
  readonly warehouses: { readonly main: string; readonly store: string }
}

type Category = keyof Catalog['categories']
interface Entry {
  readonly code: string
  readonly name: string
  readonly category: Category
  readonly cost: string
  readonly price?: string
  readonly more?: Partial<product.ProductInput>
}

const MADE = { canBeManufactured: true, canBePurchased: false } as const
const BOUGHT = { canBeSold: false } as const
const SERVICE = { type: 'service', uomCode: 'HUR' } as const
const ENTRIES: Readonly<Record<Exclude<ProductKey, 'koltukGri'>, Entry>> = {
  sunta: { code: 'HAM-SUNTA18', name: 'Suntalam levha 18 mm, meşe', category: 'HAM', cost: '1150', more: { ...BOUGHT, brandId: 'ORMAN' } },
  ayak: { code: 'HAM-AYAK', name: 'Metal masa ayağı takımı', category: 'HAM', cost: '920', more: BOUGHT },
  vida: { code: 'HAM-BAGLANTI', name: 'Bağlantı elemanı seti', category: 'HAM', cost: '65', more: BOUGHT },
  ray: { code: 'HAM-RAY45', name: 'Teleskopik çekmece rayı 45 cm (çift)', category: 'HAM', cost: '180', more: BOUGHT },
  kenar: { code: 'HAM-KENAR', name: 'PVC kenar bandı 2 mm', category: 'HAM', cost: '9', more: { ...BOUGHT, uomCode: 'MTR' } },
  tabla: { code: 'YM-TABLA140', name: 'Bantlanmış masa tablası 140x70', category: 'MAMUL', cost: '900', more: { ...MADE, canBeSold: false } },
  masa: { code: 'MSA-140', name: 'Kuzey çalışma masası 140x70', category: 'MAMUL', cost: '2600', price: '6900', more: { ...MADE, brandId: 'KUZEY' } },
  toplanti: { code: 'MSA-TOP240', name: 'Kuzey toplantı masası 240x110', category: 'MAMUL', cost: '6200', price: '16500', more: { ...MADE, brandId: 'KUZEY' } },
  keson: { code: 'KSN-3C', name: 'Üç çekmeceli keson', category: 'MAMUL', cost: '1900', price: '4850', more: { ...MADE, brandId: 'KUZEY' } },
  dolap: { code: 'DLP-2K', name: 'İki kapaklı evrak dolabı', category: 'MAMUL', cost: '3400', price: '8900', more: { ...MADE, brandId: 'KUZEY' } },
  koltukSiyah: { code: 'KLT-ERGO', name: 'Ergonomik çalışma koltuğu', category: 'TICARI', cost: '4200', price: '8400' },
  lamba: { code: 'LMB-LED', name: 'LED masa lambası', category: 'TICARI', cost: '640', price: '1390' },
  organizer: { code: 'AKS-ORG', name: 'Masaüstü düzenleyici', category: 'TICARI', cost: '140', price: '349' },
  temizleyici: { code: 'AKS-TMZ500', name: 'Mobilya yüzey temizleyici 500 ml', category: 'TICARI', cost: '58', price: '149', more: { tracking: 'lot', shelfLifeDays: 540 } },
  kurulum: { code: 'HZM-KURULUM', name: 'Yerinde montaj ve kurulum', category: 'HIZMET', cost: '450', price: '950', more: SERVICE },
  tasarim: { code: 'HZM-TASARIM', name: 'Ofis yerleşim tasarımı', category: 'HIZMET', cost: '700', price: '1800', more: SERVICE },
  nakliye: { code: 'HZM-NAKLIYE', name: 'Nakliye bedeli', category: 'HIZMET', cost: '1600', price: '2500', more: { type: 'service' } },
  boya: { code: 'HZM-FASONBOYA', name: 'Fason elektrostatik boya', category: 'HIZMET', cost: '240', more: { type: 'service', canBeSold: false } },
  bicak: { code: 'YDK-BICAK300', name: 'Panel testere bıçağı 300 mm', category: 'YEDEK', cost: '2100', more: BOUGHT },
  rulman: { code: 'YDK-RULMAN', name: 'Mil rulmanı 6205', category: 'YEDEK', cost: '310', more: BOUGHT },
}

export async function setupCatalog(w: World, company: Company): Promise<Catalog> {
  const taxGroupId = (await w.run(product.CreateTaxGroup, { code: 'KDV20', name: 'KDV %20', saleTaxIds: [company.vat20], purchaseTaxIds: [company.vat20] })).id
  const categories = {} as Record<Category, string>
  for (const [code, name] of [['HAM', 'Hammadde ve malzeme'], ['MAMUL', 'Üretilen mobilya'], ['TICARI', 'Ticari mallar'], ['HIZMET', 'Hizmetler'], ['YEDEK', 'Yedek parça']] as const)
    categories[code] = (await w.run(product.CreateCategory, { code, name, defaultTaxGroupId: taxGroupId })).id
  const brands: Record<string, string> = {}
  for (const [key, name] of [['KUZEY', 'Kuzey'], ['ORMAN', 'Orman Panel']] as const) brands[key] = (await w.run(product.CreateBrand, { name })).id
  const color = await w.run(product.CreateAttribute, { name: 'Renk', display: 'color', values: [{ code: 'SYH', name: 'Siyah', colorHex: '#1f2328' }, { code: 'GRI', name: 'Gri', colorHex: '#8a9099' }] })

  const variants = {} as Record<ProductKey, string>
  const templates = {} as Record<ProductKey, string>
  for (const [key, e] of Object.entries(ENTRIES) as Array<[Exclude<ProductKey, 'koltukGri'>, Entry]>) {
    const { brandId, ...more } = e.more ?? {}
    const created = await w.run(product.CreateProduct, { code: e.code, name: e.name, type: 'stockable', uomCode: 'C62', categoryId: categories[e.category], taxGroupId, standardCost: e.cost, ...(brandId ? { brandId: brands[brandId]! } : {}), ...more })
    templates[key] = created.id
    let detail = created
    if (key === 'koltukSiyah') {
      const values = color.values.map((v) => v.id)
      detail = await w.run(product.SetProductAttributes, { templateId: created.id, lines: [{ attributeId: color.id, valueIds: values }] })
      detail = (await w.run(product.GenerateVariants, { templateId: created.id, combinations: values.map((v) => [v]) })).product
      const of = (index: number) => detail.variants.find((v) => v.isActive && v.valueIds.includes(values[index]!))!.id
      variants.koltukSiyah = of(0)
      variants.koltukGri = of(1)
      templates.koltukGri = created.id
    } else variants[key] = detail.variants[0]!.id
    await w.run(product.ChangeLifecycle, { id: detail.id, version: detail.version, to: 'active' })
  }
  for (const key of ['koltukSiyah', 'koltukGri', 'lamba', 'organizer', 'temizleyici', 'masa'] as const) await w.run(product.GenerateInternalBarcode, { variantId: variants[key] })

  const priced = (Object.entries(ENTRIES) as Array<[ProductKey, Entry]>).filter(([, e]) => e.price)
  const list = async (input: product.PricelistInput, factor: number, digits = 0) => {
    const { id } = await w.run(product.CreatePricelist, input)
    for (const [key, e] of priced) await w.run(product.SavePricelistItem, { pricelistId: id, appliesTo: 'template', targetId: templates[key], price: (Number(e.price) * factor).toFixed(digits) })
    return id
  }
  const general = await list({ code: 'GENEL', name: 'Genel satış listesi', currencyCode: 'TRY', isDefault: true, priority: 50 }, 1)
  // On adet ve üzerinde masaya kademe fiyatı
  await w.run(product.SavePricelistItem, { pricelistId: general, appliesTo: 'template', targetId: templates.masa, minQty: '10', price: '6350' })
  const lists = {
    general,
    dealer: await list({ code: 'BAYI', name: 'Bayi listesi (%18 iskontolu)', currencyCode: 'TRY', priority: 80 }, 0.82),
    store: await list({ code: 'MAGAZA', name: 'Mağaza raf fiyatları (KDV dahil)', currencyCode: 'TRY', includesTax: true, priority: 60 }, 1.2),
    export: await list({ code: 'IHRACAT', name: 'İhracat listesi', currencyCode: 'EUR', priority: 70 }, 1 / 46, 2),
  }

  const settings = await w.ask(stock.GetStockSettings, {})
  await w.run(stock.UpdateStockSettings, { ...settings, autoReserve: 'on_confirm', fefo: true, expiryAlertDays: 60, alertUserIds: [w.user('depo')] })
  const main = (await w.run(stock.CreateWarehouse, { code: 'MRK', name: 'Merkez depo ve fabrika', type: 'main', address: 'Tuzla / İstanbul' })).id
  const store = (await w.run(stock.CreateWarehouse, { code: 'MGZ', name: 'Kadıköy mağaza deposu', type: 'store', address: 'Kadıköy / İstanbul' })).id
  for (const [code, name] of [['A-01', 'A koridoru, levha rafı'], ['A-02', 'A koridoru, metal rafı'], ['B-01', 'B koridoru, mamul rafı']] as const)
    await w.run(stock.CreateLocation, { warehouseId: main, code, name, usage: 'internal' })
  return { variants, templates, categories, lists, warehouses: { main, store } }
}
