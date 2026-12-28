/**
 * Ürün listeleri ve ürün kartı (Modül Kitapçığı product, "Ekranlar ve menü"): Genel, Birimler,
 * Stok, Teknik özellikler, Vergi, Ek bilgiler; kart altında Varyantlar ile Birimler ve barkodlar.
 */
import { ValidationError, __, translated, dateText, decimalText } from '@atlas/kernel'
import {
  pageGrid,
  pageRequest,
  respond,
  type CustomFieldDefinition,
  type CustomFieldValue,
  type HttpRequestContext,
  type HttpResponse,
} from '@atlas/sdk'
import {
  AddProductImage,
  ChangeLifecycle,
  CreateProduct,
  DeleteProduct,
  GenerateInternalBarcode,
  ListBrands,
  ListPricelists,
  ListProductImages,
  MoveProductImageFirst,
  ReadProductImage,
  RemoveProductImage,
  ListProductPrices,
  ListTaxGroups,
  RemovePricelistItem,
  SavePricelistItem,
  GenerateVariants,
  GetProductCustomFields,
  GetProductTemplate,
  ListAttributes,
  ListCategories,
  ListProductUnits,
  RemoveBarcode,
  RemoveUomConversion,
  SaveBarcode,
  SaveUomConversion,
  SetProductAttributes,
  UpdateProduct,
  ProductPanel,
  PageProducts,
  type LifecycleDto,
  type ProductDetailDto,
  type ProductInput,
  type ProductTypeDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, list, str, type FormFailure } from '../form-errors.ts'

export const TYPE_LABELS: Record<ProductTypeDto, string> = translated({
  stockable: 'Stoklu ürün',
  consumable: 'Sarf malzemesi',
  service: 'Hizmet',
})
export const TRACKING_LABELS = translated({ none: 'Takip yok', lot: 'Lot / parti', serial: 'Seri numarası' } as const)
export const LIFECYCLE_LABELS = translated({
  draft: 'Taslak',
  active: 'Etkin',
  phase_out: 'Satıştan kalkıyor',
  obsolete: 'Kullanım dışı',
} as const)
export const LIFECYCLE_BADGES = {
  draft: 'neutral',
  active: 'success',
  phase_out: 'warning',
  obsolete: 'danger',
} as const
export const BARCODE_LABELS = translated({
  ean13: 'EAN-13',
  ean8: 'EAN-8',
  upc: 'UPC-A',
  code128: 'Code 128',
  internal: 'İç barkod',
} as const)

/** "0.25" → "0,25" (ekranda Türkçe ondalık). */
export const trDecimal = (value: string | null | undefined) => (value ? decimalText(value) : '')
/** Fiyat: en az 2, gerekirse 4 ondalık ("12.5000" → "12,50", "0.3333" → "0,3333"). */
export const trPrice = (value: string) => {
  const [int, frac = ''] = value.split('.')
  return decimalText(`${int}.${frac.replace(/0+$/, '').padEnd(2, '0')}`)
}
/** "2026-12-18" → "18.12.2026" */
export const dmy = (iso: string) => (iso ? dateText(iso) : '')

// --- Listeler --------------------------------------------------------------------------------

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'code', label: 'Kod' },
  { value: 'name', label: 'Ad' },
])

async function productList(ctx: HttpRequestContext, type?: ProductTypeDto): Promise<HttpResponse> {
  const includeInactive = ctx.query.inactive === '1'
  const categoryId = typeof ctx.query.category === 'string' ? ctx.query.category : ''
  const brandId = typeof ctx.query.brand === 'string' ? ctx.query.brand : ''
  const grid = pageRequest(ctx.query, FIELDS)
  const [page, categories, canCreate, brands] = await Promise.all([
    ctx.queries.ask(PageProducts, {
      ...(type ? { type } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(brandId ? { brandId } : {}),
      ...(includeInactive ? { includeInactive } : {}),
      grid,
    }),
    ctx.queries.ask(ListCategories, {}),
    ctx.can('product.product.create'),
    ctx.queries.ask(ListBrands, {}),
  ])
  const brand = new Map(brands.map((b) => [b.id, b.name]))
  const category = new Map(categories.map((c) => [c.id, c.path]))
  const base = type === 'service' ? ctx.url('products.services') : ctx.url('products.index')
  const title = type === 'service' ? __('Hizmetler') : __('Ürünler')
  return respond.view('product::products/index', {
    title,
    ...pageGrid(grid, page, FIELDS, (p) => ({ ...p, categoryName: p.categoryId ? (category.get(p.categoryId) ?? '') : '', brandName: p.brandId ? (brand.get(p.brandId) ?? '') : '' })),
    hasBrands: brands.length > 0,
    brandName: brandId ? (brand.get(brandId) ?? '') : '',
    categoryName: categoryId ? (category.get(categoryId) ?? '') : '',
    includeInactive,
    canCreate,
    typeLabels: TYPE_LABELS,
    lifecycleLabels: LIFECYCLE_LABELS,
    lifecycleBadges: LIFECYCLE_BADGES,
    empty: type === 'service' ? __('Henüz hizmet yok') : __('Henüz ürün yok'),
    saved: ctx.query.saved === 'deleted' ? __('Ürün silindi.') : '',
    links: {
      create: `${ctx.url('products.new')}${type === 'service' ? '?type=service' : ''}`,
      show: (id: string) => ctx.url('products.show', { id }),
      image: (id: string) => `${ctx.url('images.file', { id })}?size=small`,
      toggleInactive: includeInactive ? base : `${base}?inactive=1`,
      clearCategory: base,
    },
  })
}

export const index = (ctx: HttpRequestContext) => productList(ctx)
export const services = (ctx: HttpRequestContext) => productList(ctx, 'service')

// --- Kart ------------------------------------------------------------------------------------

type Values = Record<string, unknown>

function formValues(ctx: HttpRequestContext): Values {
  const b = ctx.body
  return {
    code: str(b.code),
    name: str(b.name),
    description: str(b.description),
    type: str(b.type),
    categoryId: str(b.categoryId),
    brandId: str(b.brandId),
    uomCode: str(b.uomCode),
    saleUomCode: str(b.saleUomCode),
    purchaseUomCode: str(b.purchaseUomCode),
    gtipCode: str(b.gtipCode),
    canBeSold: flag(b.canBeSold),
    canBePurchased: flag(b.canBePurchased),
    canBeManufactured: flag(b.canBeManufactured),
    tracking: str(b.tracking) || 'none',
    shelfLifeDays: str(b.shelfLifeDays),
    weight: str(b.weight),
    volume: str(b.volume),
    dimensions: str(b.dimensions),
    taxGroupId: str(b.taxGroupId),
    standardCost: str(b.standardCost),
    isActive: flag(b.isActive),
  }
}

function toInput(v: Values): ProductInput {
  const s = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '')
  const optional = (k: string) => (s(k) ? { [k]: s(k) } : {})
  return {
    ...optional('code'),
    name: s('name'),
    ...optional('description'),
    type: s('type') as ProductTypeDto,
    ...optional('categoryId'),
    ...optional('brandId'),
    uomCode: s('uomCode'),
    ...optional('saleUomCode'),
    ...optional('purchaseUomCode'),
    ...optional('gtipCode'),
    canBeSold: v.canBeSold === true,
    canBePurchased: v.canBePurchased === true,
    canBeManufactured: v.canBeManufactured === true,
    tracking: s('tracking') as ProductInput['tracking'] & string,
    ...(s('shelfLifeDays') ? { shelfLifeDays: s('shelfLifeDays') as never as number } : {}),
    ...optional('weight'),
    ...optional('volume'),
    ...optional('dimensions'),
    ...optional('taxGroupId'),
    ...optional('standardCost'),
    ...(v.custom ? { custom: v.custom as Record<string, unknown> } : {}),
  } as ProductInput
}

function customText(d: CustomFieldDefinition, v: CustomFieldValue | undefined): string {
  if (v === undefined || v === '') return '–'
  if (typeof v === 'boolean') return v ? __('Evet') : __('Hayır')
  const label = (x: string) => d.options.find((o) => o.value === x)?.label ?? x
  if (Array.isArray(v)) return v.map(label).join(', ') || '–'
  if (d.type === 'decimal') return trDecimal(String(v))
  if (d.type === 'date') return dateText(String(v))
  return label(String(v))
}

async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetProductCustomFields, {})
  if (definitions.length === 0) return undefined
  const body =
    ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  const out: Record<string, unknown> = {}
  for (const d of definitions) {
    const raw = body[d.code]
    if (d.type === 'multiselect') out[d.code] = list(raw)
    else out[d.code] = Array.isArray(raw) ? raw[raw.length - 1] : (raw ?? null)
  }
  return out
}

/** Kartın altındaki bölümlerde (özellik, varyant, barkod, çevrim) oluşan hata. */
interface SectionFailure {
  readonly section: 'attributes' | 'variants' | 'barcodes' | 'conversions' | 'prices' | 'lifecycle' | 'images'
  readonly failure: FormFailure
  readonly values?: Values
}

const SAVED: Record<string, string> = translated({
  '1': 'Ürün kaydedildi.',
  'attributes': 'Ürünün özellikleri kaydedildi.',
  'barcodes': 'Barkodlar güncellendi.',
  'conversions': 'Birim çevrimleri güncellendi.',
  'images': 'Ürün görselleri güncellendi.',
  'prices': 'Satış fiyatları güncellendi.',
  'lifecycle': 'Ürünün durumu değiştirildi.',
})

/** Yaşam döngüsü geçişleri ve işlem bölmesindeki adları (Modül Kitapçığı product, "Durum makinesi"). */
const LIFECYCLE_ACTIONS: Record<LifecycleDto, Array<{ to: LifecycleDto; text: string; icon: string }>> = translated({
  draft: [{ to: 'active', text: 'Etkinleştir', icon: 'ti ti-circle-check' }],
  active: [{ to: 'phase_out', text: 'Satıştan kaldır', icon: 'ti ti-arrow-down' }],
  phase_out: [
    { to: 'active', text: 'Yeniden etkinleştir', icon: 'ti ti-refresh' },
    { to: 'obsolete', text: 'Kullanım dışı bırak', icon: 'ti ti-archive' },
  ],
  obsolete: [],
})

async function productForm(
  ctx: HttpRequestContext,
  data: { product?: ProductDetailDto; values: Values },
  extra: { failure?: FormFailure; saved?: string; section?: SectionFailure },
  status?: number
): Promise<HttpResponse> {
  const product = data.product
  const [categories, units, attributes, custom, canUpdate, taxGroups, canCost, canPrice, canManagePrice, canDelete] =
    await Promise.all([
      ctx.queries.ask(ListCategories, {}),
      ctx.queries.ask(ListProductUnits, {}),
      product ? ctx.queries.ask(ListAttributes, {}) : Promise.resolve([]),
      ctx.queries.ask(GetProductCustomFields, product ? { id: product.id } : {}),
      product ? ctx.can('product.product.update') : Promise.resolve(true),
      ctx.queries.ask(ListTaxGroups, {}),
      ctx.can('product.cost.read'),
      ctx.can('product.pricelist.read'),
      ctx.can('product.pricelist.manage'),
      product ? ctx.can('product.product.delete') : Promise.resolve(false),
    ])
  const [prices, pricelists, brands, images] = await Promise.all([
    product && canPrice ? ctx.queries.ask(ListProductPrices, { templateId: product.id }) : Promise.resolve([]),
    product && canManagePrice ? ctx.queries.ask(ListPricelists, {}) : Promise.resolve([]),
    ctx.queries.ask(ListBrands, {}),
    product ? ctx.queries.ask(ListProductImages, { templateId: product.id }) : Promise.resolve([]),
  ])
  const customErrors: Record<string, string> = {}
  for (const [path, message] of Object.entries(extra.failure?.fields ?? {}))
    if (path.startsWith('custom.')) customErrors[path.slice(7)] = message
  const unitName = new Map(units.map((u) => [u.code, u.name]))
  const unitLabel = (code: string) => (unitName.has(code) ? `${unitName.get(code)} (${code})` : code)
  const unitOption = (u: (typeof units)[number]) => ({
    value: u.code,
    label: u.name,
    sublabel: `${u.code} · ${u.categoryName}`,
  })
  const id = product?.id ?? ''
  const category = product?.categoryId ? categories.find((c) => c.id === product.categoryId) : undefined

  // Varyantlar: seçili özellik değerlerinin kartezyen çarpımı (kural 5); mevcutlar işaretli ve kilitli.
  const valueName = new Map(attributes.flatMap((a) => a.values.map((v) => [v.id, v.name] as const)))
  const lines = product?.attributes ?? []
  const combos = lines.reduce<string[][]>((acc, l) => acc.flatMap((c) => l.valueIds.map((v) => [...c, v])), [[]])
  const existing = new Set((product?.variants ?? []).map((v) => [...v.valueIds].sort().join(',')))
  const combinations =
    lines.length === 0 || combos.length > 500
      ? []
      : combos.map((ids) => ({
          value: ids.join(','),
          label: ids.map((v) => valueName.get(v) ?? '?').join(', '),
          exists: existing.has([...ids].sort().join(',')),
        }))
  const variantCode = new Map((product?.variants ?? []).map((v) => [v.id, v.code]))
  const activeVariants = (product?.variants ?? []).filter((v) => v.isActive)

  const panels = product ? await ctx.panels(ProductPanel, { productId: product.id }) : []
  return respond.view(
    'product::products/form',
    {
      panels,
      ...data,
      ...extra,
      canEdit: product ? canUpdate : true,
      typeOptions: Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
      trackingOptions: Object.entries(TRACKING_LABELS).map(([value, label]) => ({ value, label })),
      barcodeOptions: Object.entries(BARCODE_LABELS).map(([value, label]) => ({ value, label })),
      categoryOptions: categories.map((c) => ({ value: c.id, label: c.path, sublabel: c.code })),
      // Pasif marka yalnızca ürünün kendi markasıysa listede kalır.
      brandOptions: brands.filter((b) => b.isActive || b.id === product?.brandId).map((b) => ({ value: b.id, label: b.name })),
      images: images.map((i) => ({ ...i, url: ctx.url('images.file', { id: i.id }), small: `${ctx.url('images.file', { id: i.id })}?size=small` })),
      taxGroupOptions: taxGroups.map((g) => ({ value: g.id, label: g.name, sublabel: g.code })),
      canCost,
      canDelete,
      canPrice,
      canManagePrice,
      prices: prices.map((x) => ({
        ...x,
        priceText: x.formula || `${trPrice(x.price)} ${x.currencyCode}${x.includesTax ? ' (KDV dahil)' : ''}`,
        qtyText: Number(x.minQty) > 0 ? __('{minQty} ve üstü', { minQty: trDecimal(x.minQty) }) : __('Her miktar'),
        dateText: x.validFrom || x.validTo ? `${dmy(x.validFrom) || '…'} – ${dmy(x.validTo) || '…'}` : __('Süresiz'),
      })),
      pricelistOptions: pricelists.map((l) => ({
        value: l.id,
        label: l.name,
        sublabel: `${l.code} · ${l.currencyCode}`,
      })),
      lifecycleActions: product && canUpdate ? LIFECYCLE_ACTIONS[product.lifecycle] : [],
      unitOptions: units.map(unitOption),
      // Satış/alış birimi ve ambalaj barkodu: stok birimine çevrilebilen birimler.
      convertibleOptions: units.filter((u) => product?.convertibleUnits.includes(u.code)).map(unitOption),
      typeLabels: TYPE_LABELS,
      trackingLabels: TRACKING_LABELS,
      lifecycleLabels: LIFECYCLE_LABELS,
      lifecycleBadges: LIFECYCLE_BADGES,
      barcodeLabels: BARCODE_LABELS,
      attributes,
      combinations,
      tooManyCombinations: combos.length > 500,
      variantOptions: activeVariants.map((v) => ({ value: v.id, label: v.code, sublabel: v.nameSuffix })),
      customFields: {
        open:
          Object.keys(customErrors).length > 0 ||
          custom.definitions.some((d) => d.required && customText(d, custom.values[d.code]) === '–'),
        summary: custom.definitions
          .slice(0, 3)
          .map((d) => ({ label: d.label, value: customText(d, custom.values[d.code]) })),
        definitions: custom.definitions,
        values: (data.values.custom as Record<string, unknown> | undefined) ?? custom.values,
        errors: customErrors,
      },
      summary: product
        ? {
            category: category?.path ?? '',
            brand: brands.find((b) => b.id === product.brandId)?.name ?? '',
            uom: unitLabel(product.uomCode),
            sale: unitLabel(product.saleUomCode),
            purchase: unitLabel(product.purchaseUomCode),
            weight: product.weight ? `${trDecimal(product.weight)} kg` : '',
            volume: product.volume ? `${trDecimal(product.volume)} m³` : '',
            primaryBarcode: product.barcodes.find((b) => b.isPrimary)?.barcode ?? '',
            taxGroup: taxGroups.find((g) => g.id === product.taxGroupId)?.name ?? '',
            conversions: product.conversions.map((c) => ({
              ...c,
              text: `1 ${unitLabel(c.fromUomCode)} = ${trDecimal(c.factor)} ${unitLabel(c.toUomCode)}`,
            })),
            barcodes: product.barcodes.map((b) => ({
              ...b,
              variantCode: variantCode.get(b.variantId) ?? '',
              unitText: b.uomCode
                ? `${trDecimal(b.qty)} ${unitLabel(b.uomCode)}`
                : `${trDecimal(b.qty)} ${unitLabel(product.uomCode)}`,
            })),
            variants: product.variants.map((v) => ({ ...v, weightText: v.weight ? __('{weight} kg', { weight: trDecimal(v.weight) }) : '' })),
            lines: lines.map((l) => ({ ...l, text: l.valueIds.map((v) => valueName.get(v) ?? '?').join(', ') })),
          }
        : null,
      links: {
        index: ctx.url(product?.type === 'service' ? 'products.services' : 'products.index'),
        action: product ? ctx.url('products.update', { id }) : ctx.url('products.store'),
        attributes: product ? ctx.url('products.attributes', { id }) : '',
        variants: product ? ctx.url('products.variants', { id }) : '',
        barcodes: product ? ctx.url('products.barcodes.store', { id }) : '',
        removeBarcode: (childId: string) => ctx.url('products.barcodes.remove', { id, childId }),
        conversions: product ? ctx.url('products.conversions.store', { id }) : '',
        removeConversion: (childId: string) => ctx.url('products.conversions.remove', { id, childId }),
        variant: (variantId: string) => ctx.url('variants.show', { id: variantId }),
        existingVariant: extra.section?.failure.existingVariantId
          ? ctx.url('variants.show', { id: extra.section.failure.existingVariantId })
          : '',
        attributeSetup: ctx.url('attributes.index'),
        lifecycle: product ? ctx.url('products.lifecycle', { id }) : '',
        remove: product ? ctx.url('products.delete', { id }) : '',
        internalBarcode: product ? ctx.url('products.barcodes.internal', { id }) : '',
        images: product ? ctx.url('products.images.store', { id }) : '',
        firstImage: (childId: string) => ctx.url('products.images.first', { id, childId }),
        removeImage: (childId: string) => ctx.url('products.images.remove', { id, childId }),
        prices: product ? ctx.url('products.prices.store', { id }) : '',
        removePrice: (childId: string) => ctx.url('products.prices.remove', { id, childId }),
        pricelist: (listId: string) => ctx.url('pricelists.show', { id: listId }),
      },
    },
    status
  )
}

const TYPES = ['stockable', 'consumable', 'service']

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const type = TYPES.includes(String(ctx.query.type)) ? String(ctx.query.type) : 'stockable'
  return productForm(
    ctx,
    {
      values: {
        type,
        uomCode: 'C62',
        tracking: 'none',
        canBeSold: true,
        canBePurchased: true,
        canBeManufactured: false,
      },
    },
    {}
  )
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values: Values = { ...formValues(ctx), custom: await customInput(ctx) }
  try {
    const product = await ctx.commands.dispatch(CreateProduct, toInput(values))
    return respond.redirect(`${ctx.url('products.show', { id: product.id })}?saved=1`)
  } catch (error) {
    return productForm(ctx, { values }, { failure: formFailure(error) }, 422)
  }
}

const load = (ctx: HttpRequestContext) =>
  ctx.queries.ask(GetProductTemplate, { id: ctx.params.id! }).catch(() => undefined)

const detailValues = (p: ProductDetailDto): Values => ({
  ...p,
  categoryId: p.categoryId ?? '',
  brandId: p.brandId ?? '',
  shelfLifeDays: p.shelfLifeDays === null ? '' : String(p.shelfLifeDays),
  weight: trDecimal(p.weight),
  volume: trDecimal(p.volume),
  taxGroupId: p.taxGroupId ?? '',
  standardCost: trDecimal(p.standardCost ?? null),
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const product = await load(ctx)
  if (!product) return respond.redirect(ctx.url('products.index'))
  const key = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
  const generated = typeof ctx.query.created === 'string' ? __('{created} varyant üretildi.', { created: ctx.query.created }) : ''
  return productForm(
    ctx,
    { product, values: detailValues(product) },
    SAVED[key] || generated ? { saved: SAVED[key] || generated } : {}
  )
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const values: Values = { ...formValues(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateProduct, {
      ...toInput(values),
      id,
      version: Number(ctx.body.version),
      isActive: values.isActive as boolean,
    })
    return respond.redirect(`${ctx.url('products.show', { id })}?saved=1`)
  } catch (error) {
    const failure = formFailure(error)
    const product = await load(ctx)
    if (!product) return respond.redirect(ctx.url('products.index'))
    return productForm(ctx, { product, values }, { failure }, 422)
  }
}

/** Alt bölüm işlemi: başarıda karta döner, hatada kartı bölüm hatasıyla yeniden çizer. */
async function section(
  ctx: HttpRequestContext,
  name: SectionFailure['section'],
  action: () => Promise<string>,
  values?: Values
): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    const query = await action()
    return respond.redirect(`${ctx.url('products.show', { id })}?${query}#${name}`)
  } catch (error) {
    const failure = formFailure(error)
    const product = await load(ctx)
    if (!product) return respond.redirect(ctx.url('products.index'))
    return productForm(
      ctx,
      { product, values: detailValues(product) },
      { section: { section: name, failure, ...(values ? { values } : {}) } },
      422
    )
  }
}

export function setAttributes(ctx: HttpRequestContext): Promise<HttpResponse> {
  const raw = Array.isArray(ctx.body.lines) ? (ctx.body.lines as unknown[]) : []
  const lines = raw
    .map((l) => (l && typeof l === 'object' ? (l as Record<string, unknown>) : {}))
    .map((l) => ({ attributeId: str(l.attributeId), valueIds: list(l.valueIds) }))
    .filter((l) => l.attributeId && l.valueIds.length > 0)
  return section(ctx, 'attributes', async () => {
    await ctx.commands.dispatch(SetProductAttributes, { templateId: ctx.params.id!, lines })
    return 'saved=attributes'
  })
}

export function generate(ctx: HttpRequestContext): Promise<HttpResponse> {
  return section(ctx, 'variants', async () => {
    const result = await ctx.commands.dispatch(GenerateVariants, {
      templateId: ctx.params.id!,
      combinations: list(ctx.body.combinations).map((c) => c.split(',')),
    })
    return `created=${result.created}`
  })
}

export function addImage(ctx: HttpRequestContext): Promise<HttpResponse> {
  return section(ctx, 'images', async () => {
    const files = ctx.fileLists.image ?? []
    const reject = (message: string) => new ValidationError(__('Geçersiz girdi'), [{ path: 'image', message }])
    if (!files.length) throw reject(__('Dosya seçin.'))
    for (const file of files) {
      if (file.error) throw reject(`${file.name}: ${file.error}`)
      await ctx.commands.dispatch(AddProductImage, { templateId: ctx.params.id!, name: file.name, data: file.bytes })
    }
    return 'saved=images'
  })
}

export function firstImage(ctx: HttpRequestContext): Promise<HttpResponse> {
  return section(ctx, 'images', async () => {
    await ctx.commands.dispatch(MoveProductImageFirst, { id: ctx.params.childId! })
    return 'saved=images'
  })
}

export function removeImage(ctx: HttpRequestContext): Promise<HttpResponse> {
  return section(ctx, 'images', async () => {
    await ctx.commands.dispatch(RemoveProductImage, { id: ctx.params.childId! })
    return 'saved=images'
  })
}

/** Görselin içeriği; `<img>` bu adresi gösterir. */
export async function image(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { name, mime, data } = await ctx.queries.ask(ReadProductImage, { id: ctx.params.id!, ...(ctx.query.size === 'small' ? { thumbnail: true } : {}) })
  return { kind: 'download', filename: name, contentType: mime, body: data, inline: true }
}

export function addBarcode(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    variantId: str(ctx.body.variantId),
    barcode: str(ctx.body.barcode),
    type: str(ctx.body.type),
    uomCode: str(ctx.body.uomCode),
    qty: str(ctx.body.qty),
    isPrimary: flag(ctx.body.isPrimary),
  }
  return section(
    ctx,
    'barcodes',
    async () => {
      await ctx.commands.dispatch(SaveBarcode, {
        variantId: values.variantId,
        barcode: values.barcode,
        type: values.type as never,
        ...(values.uomCode ? { uomCode: values.uomCode } : {}),
        ...(values.qty ? { qty: values.qty } : {}),
        ...(values.isPrimary ? { isPrimary: true } : {}),
      })
      return 'saved=barcodes'
    },
    values
  )
}

export function removeBarcode(ctx: HttpRequestContext): Promise<HttpResponse> {
  return section(ctx, 'barcodes', async () => {
    await ctx.commands.dispatch(RemoveBarcode, { id: ctx.params.childId! })
    return 'saved=barcodes'
  })
}

export function addConversion(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    fromUomCode: str(ctx.body.fromUomCode),
    toUomCode: str(ctx.body.toUomCode),
    factor: str(ctx.body.factor),
  }
  return section(
    ctx,
    'conversions',
    async () => {
      await ctx.commands.dispatch(SaveUomConversion, { templateId: ctx.params.id!, ...values })
      return 'saved=conversions'
    },
    values
  )
}

export function removeConversion(ctx: HttpRequestContext): Promise<HttpResponse> {
  return section(ctx, 'conversions', async () => {
    await ctx.commands.dispatch(RemoveUomConversion, { id: ctx.params.childId! })
    return 'saved=conversions'
  })
}

export function changeLifecycle(ctx: HttpRequestContext): Promise<HttpResponse> {
  return section(ctx, 'lifecycle', async () => {
    await ctx.commands.dispatch(ChangeLifecycle, {
      id: ctx.params.id!,
      version: Number(ctx.body.version),
      to: str(ctx.body.to) as LifecycleDto,
    })
    return 'saved=lifecycle'
  })
}

export function internalBarcode(ctx: HttpRequestContext): Promise<HttpResponse> {
  return section(ctx, 'barcodes', async () => {
    await ctx.commands.dispatch(GenerateInternalBarcode, { variantId: str(ctx.body.variantId) })
    return 'saved=barcodes'
  })
}

/** Satış bölümü: ürüne (ya da bir varyantına) fiyat listesi satırı ekler. */
export function addPrice(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const values: Values = {
    pricelistId: str(b.pricelistId),
    variantId: str(b.variantId),
    minQty: str(b.minQty),
    uomCode: str(b.uomCode),
    price: str(b.price),
    validFrom: str(b.validFrom),
    validTo: str(b.validTo),
  }
  const s = (k: string) => values[k] as string
  const optional = (k: string) => (s(k) ? { [k]: s(k) } : {})
  return section(
    ctx,
    'prices',
    async () => {
      await ctx.commands.dispatch(SavePricelistItem, {
        pricelistId: s('pricelistId'),
        appliesTo: s('variantId') ? 'variant' : 'template',
        targetId: s('variantId') || ctx.params.id!,
        price: s('price').replace(',', '.'),
        ...(s('minQty') ? { minQty: s('minQty').replace(',', '.') } : {}),
        ...optional('uomCode'),
        ...optional('validFrom'),
        ...optional('validTo'),
      })
      return 'saved=prices'
    },
    values
  )
}

export function removePrice(ctx: HttpRequestContext): Promise<HttpResponse> {
  return section(ctx, 'prices', async () => {
    await ctx.commands.dispatch(RemovePricelistItem, { id: ctx.params.childId! })
    return 'saved=prices'
  })
}

// --- Silme -------------------------------------------------------------------------------

/** Onay sayfası: silme geri alınamaz; hareket görmüş ürün için pasife alma önerilir. */
export async function confirmDelete(ctx: HttpRequestContext, failure?: FormFailure): Promise<HttpResponse> {
  const product = await load(ctx)
  if (!product) return respond.redirect(ctx.url('products.index'))
  return respond.view(
    'product::products/delete',
    {
      product,
      failure,
      links: {
        show: ctx.url('products.show', { id: product.id }),
        action: ctx.url('products.destroy', { id: product.id }),
        index: ctx.url('products.index'),
      },
    },
    failure ? 422 : 200
  )
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteProduct, { id: ctx.params.id! })
    return respond.redirect(`${ctx.url('products.index')}?saved=deleted`)
  } catch (error) {
    return confirmDelete(ctx, formFailure(error))
  }
}
