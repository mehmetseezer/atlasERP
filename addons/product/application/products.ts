/**
 * Ürün şablonu, varyant, barkod ve ürüne özel birim çevrimi (Modül Kitapçığı product,
 * "İş kuralları" 1–5).
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  foldTr,
  ID,
  InputReader,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  ConvertProductQuantity,
  CreateProduct,
  DeleteProduct,
  ProductDeleteCheck,
  FindProducts,
  GenerateVariants,
  GetProduct,
  GetProductByBarcode,
  GetProductCustomFields,
  GetProductTemplate,
  ListProducts,
  ListProductUnits,
  ListVariants,
  ProductCreatedV1,
  ProductTypeChangeCheck,
  ProductUpdatedV1,
  RemoveBarcode,
  RemoveUomConversion,
  SaveBarcode,
  SaveUomConversion,
  SetProductAttributes,
  UpdateProduct,
  UpdateVariant,
  PageProducts,
  type BarcodeDto,
  type BarcodeTypeDto,
  type ProductDetailDto,
  type ProductDto,
  type ProductInfoDto,
  type ProductInput,
  type ProductSummaryDto,
  type ProductTypeDto,
  type ProductUnitDto,
  type TrackingDto,
  type UomConversionDto,
  type VariantDto,
} from '../contracts/index.ts'
import {
  BARCODE_TYPES,
  GTIP,
  PRODUCT_CODE,
  PRODUCT_TYPES,
  TRACKING_TYPES,
  barcodeError,
  combinationKey,
  div,
  formatRatio,
  mul,
  normalizeDecimal,
  parseDecimal,
  ratio,
  unitRatios,
  variantCode,
  type Conversion,
  type Ratio,
  type UnitInfo,
} from '../domain/product.ts'
import { COST_READ, CREATE, READ, UPDATE, opt, type ProductDeps } from './deps.ts'
import { loadSettings } from './settings.ts'
import type { BarcodeRow, ConversionRow, TemplateRow, VariantRow } from './rows.ts'

export const PRODUCT_SEQUENCE = translated({
  code: 'product.product',
  pattern: 'UR-{SEQ:6}',
  reset: 'never',
  label: 'Ürün kodu',
} as const)

/** Özel alan hedefleri (ADR-0010). */
export const TEMPLATE_RESOURCE = 'product.template'
export const VARIANT_RESOURCE = 'product.variant'
export const CATEGORY_RESOURCE = 'product.category'

const UNIT = /^[A-Z0-9]{1,3}$/
/** Arama için katlama: Türkçe küçük harf, ı/i ayrımı yok (TSHIRT ↔ tshirt, Işık ↔ ışık). */
const fold = foldTr
const MAX_COMBINATIONS = 500

// --- Birimler --------------------------------------------------------------------------------

export async function unitMap(deps: ProductDeps): Promise<Map<string, UnitInfo & { name: string }>> {
  const list = await deps.units.list()
  return new Map(
    list.map((u) => [
      u.code,
      {
        code: u.code,
        name: u.name,
        categoryCode: u.categoryCode,
        convertible: u.convertible,
        factor: ratio(BigInt(u.factor.numerator), BigInt(u.factor.denominator)),
        rounding: u.rounding,
      },
    ])
  )
}

const toConversions = (rows: readonly ConversionRow[]): Conversion[] =>
  rows.map((c) => ({ from: c.from_uom_code, to: c.to_uom_code, factor: parseDecimal(c.factor)! }))

/** Ürünün birimlerinin stok birimi cinsinden karşılıkları. */
export async function ratiosOf(
  deps: ProductDeps,
  template: Pick<TemplateRow, 'id' | 'uom_code'>,
  units?: Map<string, UnitInfo>,
  conversions?: readonly ConversionRow[]
): Promise<Map<string, Ratio>> {
  const map = units ?? (await unitMap(deps))
  const stock = map.get(template.uom_code)
  if (!stock) return new Map()
  const rows = conversions ?? (await deps.t.conversions.find({ template_id: template.id }))
  return unitRatios(stock, map, toConversions(rows))
}

// --- Eşleme ----------------------------------------------------------------------------------

function toProduct(r: TemplateRow, variantCount: number, canCost = false): ProductDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    type: r.type,
    categoryId: r.category_id,
    brandId: r.brand_id,
    uomCode: r.uom_code,
    lifecycle: r.lifecycle,
    variantCount,
    isActive: r.is_active === 1,
    description: r.description,
    saleUomCode: r.sale_uom_code,
    purchaseUomCode: r.purchase_uom_code,
    gtipCode: r.gtip_code,
    canBeSold: r.can_be_sold === 1,
    canBePurchased: r.can_be_purchased === 1,
    canBeManufactured: r.can_be_manufactured === 1,
    tracking: r.tracking,
    shelfLifeDays: r.shelf_life_days,
    weight: r.weight,
    volume: r.volume,
    dimensions: r.dimensions,
    taxGroupId: r.tax_group_id,
    ...(canCost ? { standardCost: r.standard_cost } : {}),
    version: r.version,
  }
}

const toSummary = (r: TemplateRow, variantCount: number): ProductSummaryDto => ({
  id: r.id,
  code: r.code,
  name: r.name,
  type: r.type,
  categoryId: r.category_id,
  brandId: r.brand_id,
  uomCode: r.uom_code,
  lifecycle: r.lifecycle,
  variantCount,
  isActive: r.is_active === 1,
})

export const variantName = (t: Pick<TemplateRow, 'name'>, v: Pick<VariantRow, 'name_suffix'>) =>
  v.name_suffix ? `${t.name} (${v.name_suffix})` : t.name

function toVariant(t: TemplateRow, v: VariantRow, primary: string | null): VariantDto {
  return {
    id: v.id,
    templateId: v.template_id,
    code: v.code,
    name: variantName(t, v),
    nameSuffix: v.name_suffix,
    valueIds: v.combination ? v.combination.split(',') : [],
    weight: v.weight ?? t.weight,
    barcodePrimary: primary,
    isActive: v.is_active === 1,
    version: v.version,
  }
}

const toBarcode = (b: BarcodeRow): BarcodeDto => ({
  id: b.id,
  variantId: b.variant_id,
  barcode: b.barcode,
  type: b.type,
  uomCode: b.uom_code,
  qty: b.qty,
  isPrimary: b.is_primary === 1,
})

const toConversion = (c: ConversionRow): UomConversionDto => ({
  id: c.id,
  fromUomCode: c.from_uom_code,
  toUomCode: c.to_uom_code,
  factor: c.factor,
})

export function toInfo(t: TemplateRow, v: VariantRow): ProductInfoDto {
  return {
    variantId: v.id,
    templateId: t.id,
    categoryId: t.category_id,
    code: v.code,
    name: variantName(t, v),
    type: t.type,
    uomCode: t.uom_code,
    saleUomCode: t.sale_uom_code,
    purchaseUomCode: t.purchase_uom_code,
    tracking: t.tracking,
    weight: v.weight ?? t.weight,
    gtipCode: t.gtip_code,
    taxGroupId: t.tax_group_id,
    lifecycle: t.lifecycle,
    canBeSold: t.can_be_sold === 1,
    canBePurchased: t.can_be_purchased === 1,
    canBeManufactured: t.can_be_manufactured === 1,
    isActive: t.is_active === 1 && v.is_active === 1,
  }
}

const notFound = () => new NotFoundError(__('Ürün bulunamadı.'))

export async function loadTemplate(deps: ProductDeps, id: string, lock = false): Promise<TemplateRow> {
  const row = lock ? await deps.t.templates.lockForUpdate({ id }) : await deps.t.templates.findOne({ id })
  if (!row) throw notFound()
  return row
}

export async function loadDetail(deps: ProductDeps, id: string, canCost = false): Promise<ProductDetailDto> {
  const t = await loadTemplate(deps, id)
  const [lines, attributes, values, variants, conversions] = await Promise.all([
    deps.t.templateAttributes.find({ template_id: t.id }),
    deps.t.attributes.find({}),
    deps.t.values.find({}),
    deps.t.variants.find({ template_id: t.id }, { orderBy: [['code', 'asc']] }),
    deps.t.conversions.find({ template_id: t.id }, { orderBy: [['created_at', 'asc']] }),
  ])
  const barcodes = (await Promise.all(variants.map((v) => deps.t.barcodes.find({ variant_id: v.id })))).flat()
  const valueOrder = new Map(values.map((v) => [v.id, v.sequence]))
  const attributeLines = attributes
    .filter((a) => lines.some((l) => l.attribute_id === a.id))
    .sort((a, b) => a.sequence - b.sequence || a.name.localeCompare(b.name, 'tr'))
    .map((a) => ({
      attributeId: a.id,
      attributeName: a.name,
      valueIds: lines
        .filter((l) => l.attribute_id === a.id)
        .map((l) => l.value_id)
        .sort((x, y) => (valueOrder.get(x) ?? 0) - (valueOrder.get(y) ?? 0)),
    }))
  const primary = new Map(barcodes.filter((b) => b.is_primary === 1).map((b) => [b.variant_id, b.barcode]))
  const ratios = await ratiosOf(deps, t, undefined, conversions)
  return {
    ...toProduct(t, variants.filter((v) => v.is_active === 1).length, canCost),
    attributes: attributeLines,
    variants: variants.map((v) => toVariant(t, v, primary.get(v.id) ?? null)),
    barcodes: barcodes
      .sort((a, b) => b.is_primary - a.is_primary || a.created_at.localeCompare(b.created_at))
      .map(toBarcode),
    conversions: conversions.map(toConversion),
    convertibleUnits: [...ratios.keys()],
  }
}

/** Kartı, kullanıcının maliyet görme iznine göre döner (kabul 6). */
const detailFor = async (deps: ProductDeps, ctx: Pick<HandlerContext, 'can'>, id: string) =>
  loadDetail(deps, id, await ctx.can(COST_READ))

/** Kural: maliyet alanı yalnızca `product.cost.read` izniyle değiştirilir. */
async function assertCost(ctx: Pick<HandlerContext, 'can'>, input: ProductInput): Promise<boolean> {
  const canCost = await ctx.can(COST_READ)
  if (input.standardCost !== undefined && !canCost)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'standardCost', message: __('maliyet görme yetkiniz yok') }])
  return canCost
}

/** Vergi grubu: üründe yoksa kategorinin, o da yoksa ürün ayarlarının varsayılanı. */
export async function defaultTaxGroup(deps: ProductDeps, input: ProductInput): Promise<string | null> {
  if (input.taxGroupId) return input.taxGroupId
  const category = input.categoryId ? await deps.t.categories.findOne({ id: input.categoryId }) : undefined
  return category?.default_tax_group_id ?? (await loadSettings(deps)).default_tax_group_id
}

// --- Girdi okuma -----------------------------------------------------------------------------

function decimal(r: InputReader, path: string, scale = 6): string | undefined {
  const raw = r.text(path, { max: 20 })
  if (!raw) return undefined
  const value = normalizeDecimal(raw, scale)
  if (!value) r.issues.push({ path, message: __('sıfırdan büyük sayı (en çok {scale} ondalık)', { scale }) })
  return value
}

export function readProduct(r: InputReader): ProductInput {
  const code = r.text('code', { max: 40 })?.toUpperCase()
  if (code && !PRODUCT_CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, . - _ (en çok 40)') })
  const type = r.text('type', { required: true }) ?? ''
  if (type && !PRODUCT_TYPES.includes(type as ProductTypeDto))
    r.issues.push({ path: 'type', message: __('geçersiz değer') })
  const tracking = r.text('tracking') || 'none'
  if (!TRACKING_TYPES.includes(tracking as TrackingDto)) r.issues.push({ path: 'tracking', message: __('geçersiz değer') })
  // Kural 4: takip türü yalnızca stoklu üründe geçerlidir.
  if (tracking !== 'none' && type && type !== 'stockable')
    r.issues.push({ path: 'tracking', message: __('yalnızca stoklu üründe seçilebilir') })
  const shelfLifeDays = r.int('shelfLifeDays', { min: 1, max: 36500 })
  const bools = {
    canBeSold: r.bool('canBeSold'),
    canBePurchased: r.bool('canBePurchased'),
    canBeManufactured: r.bool('canBeManufactured'),
    isActive: r.bool('isActive'),
  }
  return {
    ...opt('code', code),
    name: r.text('name', { required: true, max: 200 }) ?? '',
    ...opt('description', r.text('description', { max: 4000 })),
    type: type as ProductTypeDto,
    ...opt('categoryId', r.text('categoryId', { pattern: ID })),
    ...opt('brandId', r.text('brandId', { pattern: ID })),
    uomCode: r.text('uomCode', { required: true, pattern: UNIT, patternMessage: __('birim kodu') }) ?? '',
    ...opt('saleUomCode', r.text('saleUomCode', { pattern: UNIT, patternMessage: __('birim kodu') })),
    ...opt('purchaseUomCode', r.text('purchaseUomCode', { pattern: UNIT, patternMessage: __('birim kodu') })),
    ...opt('gtipCode', r.text('gtipCode', { pattern: GTIP, patternMessage: __('12 haneli olmalı') })),
    tracking: tracking as TrackingDto,
    ...(shelfLifeDays !== undefined ? { shelfLifeDays } : {}),
    ...opt('weight', decimal(r, 'weight')),
    ...opt('volume', decimal(r, 'volume')),
    ...opt('dimensions', r.text('dimensions', { max: 60 })),
    ...opt('taxGroupId', r.text('taxGroupId', { pattern: ID })),
    ...opt('standardCost', decimal(r, 'standardCost', 4)),
    ...Object.fromEntries(Object.entries(bools).filter(([, v]) => v !== undefined)),
  }
}

function withCustom<T extends ProductInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

// --- Denetimler ------------------------------------------------------------------------------

/** Kategori ve birim başvuruları; kural 3 (satış/alış birimi stok birimine çevrilebilmeli). */
export async function checkProduct(deps: ProductDeps, input: ProductInput, templateId?: string): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  if (input.categoryId && !(await deps.t.categories.findOne({ id: input.categoryId })))
    issues.push({ path: 'categoryId', message: __('listede yok') })
  if (input.brandId && !(await deps.t.brands.findOne({ id: input.brandId }))) issues.push({ path: 'brandId', message: __('listede yok') })
  if (input.taxGroupId && !(await deps.t.taxGroups.findOne({ id: input.taxGroupId, is_active: 1 })))
    issues.push({ path: 'taxGroupId', message: __('listede yok') })
  const units = await unitMap(deps)
  const sale = input.saleUomCode ?? input.uomCode
  const purchase = input.purchaseUomCode ?? input.uomCode
  for (const [path, code] of [
    ['uomCode', input.uomCode],
    ['saleUomCode', sale],
    ['purchaseUomCode', purchase],
  ] as const)
    if (!units.has(code)) issues.push({ path, message: __('birim listesinde yok') })
  if (issues.length === 0) {
    const conversions = templateId ? await deps.t.conversions.find({ template_id: templateId }) : []
    const ratios = await ratiosOf(deps, { id: templateId ?? '', uom_code: input.uomCode }, units, conversions)
    for (const [path, code] of [
      ['saleUomCode', sale],
      ['purchaseUomCode', purchase],
    ] as const)
      if (!ratios.has(code))
        issues.push({
          path,
          message: templateId
            ? __('stok birimine çevrilemiyor; önce "Birimler ve barkodlar" bölümünde çevrim tanımlayın')
            : __('stok birimine çevrilemiyor; ürünü stok birimiyle kaydedip çevrim tanımladıktan sonra seçin'),
        })
  }
  if (issues.length > 0) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Kural 1: ürün kodu ve varyant kodu şirket içinde benzersiz. */
export async function assertCodeFree(
  deps: ProductDeps,
  code: string,
  path: string,
  own: { templateId?: string; variantId?: string }
) {
  const template = await deps.t.templates.findOne({ code })
  const variant = await deps.t.variants.findOne({ code })
  const taken =
    (template && template.id !== own.templateId) ||
    (variant && variant.id !== own.variantId && variant.template_id !== own.templateId)
  if (taken)
    throw new ValidationError(__('Geçersiz girdi'), [{ path, message: __('{code} kodu başka bir üründe kullanılıyor', { code }) }])
}

export function productColumns(input: ProductInput) {
  return {
    name: input.name,
    description: input.description ?? '',
    type: input.type,
    category_id: input.categoryId ?? null,
    brand_id: input.brandId ?? null,
    uom_code: input.uomCode,
    sale_uom_code: input.saleUomCode ?? input.uomCode,
    purchase_uom_code: input.purchaseUomCode ?? input.uomCode,
    gtip_code: input.gtipCode ?? '',
    can_be_sold: input.canBeSold === false ? 0 : 1,
    can_be_purchased: input.canBePurchased === false ? 0 : 1,
    can_be_manufactured: input.canBeManufactured ? 1 : 0,
    tracking: input.type === 'stockable' ? (input.tracking ?? 'none') : 'none',
    shelf_life_days: input.shelfLifeDays ?? null,
    weight: input.weight ?? null,
    volume: input.volume ?? null,
    dimensions: input.dimensions ?? '',
    tax_group_id: input.taxGroupId ?? null,
  } satisfies Partial<TemplateRow>
}

const FIELD_NAMES: Record<string, string> = {
  code: 'code',
  name: 'name',
  description: 'description',
  type: 'type',
  category_id: 'categoryId',
  brand_id: 'brandId',
  uom_code: 'uomCode',
  sale_uom_code: 'saleUomCode',
  purchase_uom_code: 'purchaseUomCode',
  gtip_code: 'gtipCode',
  can_be_sold: 'canBeSold',
  can_be_purchased: 'canBePurchased',
  can_be_manufactured: 'canBeManufactured',
  tracking: 'tracking',
  shelf_life_days: 'shelfLifeDays',
  weight: 'weight',
  volume: 'volume',
  dimensions: 'dimensions',
  is_active: 'isActive',
  tax_group_id: 'taxGroupId',
  standard_cost: 'standardCost',
}

async function touch(
  deps: ProductDeps,
  ctx: HandlerContext,
  t: TemplateRow,
  changed: string,
  variantId: string | null = null
) {
  await deps.t.templates.update({ id: t.id }, { updated_at: ctx.now().toISOString(), version: t.version + 1 })
  ctx.publish(ProductUpdatedV1, { templateId: t.id, variantId, changed: [changed] }, { aggregateId: t.id })
}

export function newVariant(
  ctx: HandlerContext,
  t: TemplateRow,
  code: string,
  combination: string,
  suffix: string
): VariantRow {
  const now = ctx.now().toISOString()
  return {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    template_id: t.id,
    code,
    combination,
    name_suffix: suffix,
    weight: null,
    is_active: 1,
    version: 1,
    created_at: now,
    updated_at: now,
  }
}

// --- Sorgular --------------------------------------------------------------------------------

export function productQueryHandlers(deps: ProductDeps) {
  const activeCounts = async (templateIds?: readonly string[]) => {
    const counts = new Map<string, number>()
    for (const v of await deps.t.variants.select({ where: { is_active: 1, ...(templateIds ? { template_id: { in: templateIds } } : {}) } }))
      counts.set(v.template_id, (counts.get(v.template_id) ?? 0) + 1)
    return counts
  }

  const list: QueryHandlerRegistration<
    { type?: ProductTypeDto; categoryId?: string; brandId?: string; includeInactive?: boolean },
    ProductSummaryDto[]
  > = {
    query: ListProducts,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const type = r.text('type')
      if (type && !PRODUCT_TYPES.includes(type as ProductTypeDto)) r.issues.push({ path: 'type', message: __('geçersiz') })
      const categoryId = r.text('categoryId', { pattern: ID })
      const brandId = r.text('brandId', { pattern: ID })
      const includeInactive = r.bool('includeInactive')
      r.done()
      return {
        ...opt('type', type as ProductTypeDto),
        ...opt('categoryId', categoryId),
        ...opt('brandId', brandId),
        ...(includeInactive ? { includeInactive } : {}),
      }
    },
    async handle(input) {
      const counts = await activeCounts()
      return (await deps.t.templates.find({}))
        .filter(
          (t) =>
            (input.includeInactive || t.is_active === 1) &&
            (!input.type || t.type === input.type) &&
            (!input.categoryId || t.category_id === input.categoryId) &&
            (!input.brandId || t.brand_id === input.brandId)
        )
        .sort((a, b) => a.code.localeCompare(b.code, 'tr'))
        .map((t) => toSummary(t, counts.get(t.id) ?? 0))
    },
  }

  const page: QueryHandlerRegistration<
    { type?: ProductTypeDto; categoryId?: string; brandId?: string; includeInactive?: boolean; grid: PageRequest },
    PageResult<ProductSummaryDto>
  > = {
    query: PageProducts,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const type = r.text('type')
      if (type && !PRODUCT_TYPES.includes(type as ProductTypeDto)) r.issues.push({ path: 'type', message: __('geçersiz') })
      const categoryId = r.text('categoryId', { pattern: ID })
      const brandId = r.text('brandId', { pattern: ID })
      const includeInactive = r.bool('includeInactive')
      const grid = readPageRequest(r)
      r.done()
      return {
        ...opt('type', type as ProductTypeDto),
        ...opt('categoryId', categoryId),
        ...opt('brandId', brandId),
        ...(includeInactive ? { includeInactive } : {}),
        grid,
      }
    },
    async handle(input, ctx) {
      const found = await tablePage<TemplateRow>(
        deps.t.templates,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(TEMPLATE_RESOURCE) } }] },
          where: {
            ...(input.includeInactive ? {} : { is_active: 1 }),
            ...(input.type ? { type: input.type } : {}),
            ...(input.categoryId ? { category_id: input.categoryId } : {}),
            ...(input.brandId ? { brand_id: input.brandId } : {}),
          },
          orderBy: [['code', 'asc', 'text']],
        },
        input.grid,
        { code: 'code', name: 'name' }
      )
      const ids = found.rows.map((t) => t.id)
      const counts = await activeCounts(ids)
      const covers = new Map<string, string>()
      for (const i of await deps.t.images.select({ where: { template_id: { in: ids } }, orderBy: [['sequence', 'asc']] }))
        if (!covers.has(i.template_id)) covers.set(i.template_id, i.id)
      return { ...found, rows: found.rows.map((t) => ({ ...toSummary(t, counts.get(t.id) ?? 0), ...opt('coverImageId', covers.get(t.id)) })) }
    },
  }

  const get: QueryHandlerRegistration<{ id: string }, ProductDetailDto> = {
    query: GetProductTemplate,
    access: READ,
    handle: (input, ctx) => detailFor(deps, ctx, String(input?.id ?? '')),
  }

  const variants: QueryHandlerRegistration<
    { includeInactive?: boolean },
    Array<VariantDto & { readonly type: ProductTypeDto }>
  > = {
    query: ListVariants,
    access: READ,
    async handle(input) {
      const [templates, rows, barcodes] = await Promise.all([
        deps.t.templates.find({}),
        deps.t.variants.find({}, { orderBy: [['code', 'asc']] }),
        deps.t.barcodes.find({ is_primary: 1 }),
      ])
      const byId = new Map(templates.map((t) => [t.id, t]))
      const primary = new Map(barcodes.map((b) => [b.variant_id, b.barcode]))
      return rows
        .filter((v) => input?.includeInactive || (v.is_active === 1 && byId.get(v.template_id)?.is_active === 1))
        .map((v) => {
          const t = byId.get(v.template_id)!
          return { ...toVariant(t, v, primary.get(v.id) ?? null), type: t.type }
        })
    },
  }

  const customFields: QueryHandlerRegistration<
    { id?: string },
    { definitions: CustomFieldDefinition[]; values: CustomFieldValues }
  > = {
    query: GetProductCustomFields,
    access: READ,
    async handle(input, ctx) {
      const definitions = await ctx.customFields.definitions(TEMPLATE_RESOURCE)
      if (!input?.id) return { definitions, values: {} }
      const t = await loadTemplate(deps, String(input.id))
      return { definitions, values: await ctx.customFields.values(TEMPLATE_RESOURCE, t.id) }
    },
  }

  const info = async (variantId: string): Promise<ProductInfoDto> => {
    const v = await deps.t.variants.findOne({ id: variantId })
    if (!v) throw notFound()
    return toInfo(await loadTemplate(deps, v.template_id), v)
  }

  const getProduct: QueryHandlerRegistration<{ variantId: string }, ProductInfoDto> = {
    query: GetProduct,
    access: READ,
    handle: (input) => info(String(input?.variantId ?? '')),
  }

  const find: QueryHandlerRegistration<
    { search?: string; sellable?: boolean; purchasable?: boolean; limit?: number },
    ProductInfoDto[]
  > = {
    query: FindProducts,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const search = r.text('search', { max: 60 })
      const sellable = r.bool('sellable')
      const purchasable = r.bool('purchasable')
      const limit = r.int('limit', { min: 1, max: 10_000 })
      r.done()
      return {
        ...opt('search', search),
        ...(sellable ? { sellable } : {}),
        ...(purchasable ? { purchasable } : {}),
        ...(limit ? { limit } : {}),
      }
    },
    async handle(input) {
      const needle = fold(input.search ?? '')
      const [templates, rows, barcodes] = await Promise.all([
        deps.t.templates.find({ is_active: 1 }),
        deps.t.variants.find({ is_active: 1 }),
        needle ? deps.t.barcodes.find({}) : Promise.resolve([]),
      ])
      const byId = new Map(templates.map((t) => [t.id, t]))
      const blockPhaseOut = (await loadSettings(deps)).phase_out_purchase === 'block'
      const byBarcode = new Set(barcodes.filter((b) => fold(b.barcode).startsWith(needle)).map((b) => b.variant_id))
      return rows
        .map((v) => [byId.get(v.template_id), v] as const)
        .filter((pair): pair is readonly [TemplateRow, VariantRow] => {
          const [t, v] = pair
          // Yaşam döngüsü: taslak ve kullanım dışı ürün belgede seçilemez; satıştan kalkan ürün
          // satılır, satın alınması ayara bağlıdır.
          if (!t || t.lifecycle === 'draft' || t.lifecycle === 'obsolete') return false
          if (input.sellable && t.can_be_sold !== 1) return false
          if (input.purchasable && (t.can_be_purchased !== 1 || (t.lifecycle === 'phase_out' && blockPhaseOut)))
            return false
          if (!needle) return true
          return fold(v.code).startsWith(needle) || fold(variantName(t, v)).startsWith(needle) || byBarcode.has(v.id)
        })
        .sort(([, a], [, b]) => a.code.localeCompare(b.code, 'tr'))
        .slice(0, input.limit ?? 20)
        .map(([t, v]) => toInfo(t, v))
    },
  }

  const byBarcode: QueryHandlerRegistration<
    { barcode: string },
    { product: ProductInfoDto; uomCode: string; qty: string }
  > = {
    query: GetProductByBarcode,
    access: READ,
    async handle(input) {
      const b = await deps.t.barcodes.findOne({ barcode: String(input?.barcode ?? '').trim() })
      if (!b) throw new NotFoundError(__('Bu barkodla tanımlı ürün yok.'))
      const product = await info(b.variant_id)
      return { product, uomCode: b.uom_code ?? product.uomCode, qty: b.qty }
    },
  }

  const convert: QueryHandlerRegistration<
    { variantId: string; quantity: string; from: string; to: string },
    { quantity: string; unit: string }
  > = {
    query: ConvertProductQuantity,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const quantity = r.text('quantity', { required: true, max: 24 }) ?? ''
      if (quantity && !parseDecimal(quantity)) r.issues.push({ path: 'quantity', message: __('sayı olmalı') })
      const from = r.text('from', { required: true, pattern: UNIT }) ?? ''
      const to = r.text('to', { required: true, pattern: UNIT }) ?? ''
      r.done()
      return { variantId, quantity, from, to }
    },
    async handle(input) {
      const v = await deps.t.variants.findOne({ id: input.variantId })
      if (!v) throw notFound()
      const t = await loadTemplate(deps, v.template_id)
      const units = await unitMap(deps)
      const ratios = await ratiosOf(deps, t, units)
      const from = ratios.get(input.from)
      const to = ratios.get(input.to)
      if (!from || !to)
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: !from ? 'from' : 'to', message: __('bu ürün için birim çevrimi tanımlı değil') },
        ])
      const result = div(mul(parseDecimal(input.quantity)!, from), to)
      return { quantity: formatRatio(result, units.get(input.to)?.rounding ?? 0), unit: input.to }
    },
  }

  const units: QueryHandlerRegistration<Record<string, never>, ProductUnitDto[]> = {
    query: ListProductUnits,
    access: READ,
    async handle() {
      return (await deps.units.list()).map((u) => ({
        code: u.code,
        name: u.name,
        symbol: u.symbol,
        categoryName: u.categoryName,
        convertible: u.convertible,
      }))
    },
  }

  return [list, page, get, variants, customFields, getProduct, find, byBarcode, convert, units]
}

// --- Komutlar --------------------------------------------------------------------------------

export function productCommandHandlers(deps: ProductDeps) {
  const create: CommandHandlerRegistration<ProductInput, ProductDetailDto> = {
    command: CreateProduct,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readProduct(r)
      r.done()
      return withCustom(value, input)
    },
    async handle(input, ctx) {
      await checkProduct(deps, input)
      const canCost = await assertCost(ctx, input)
      const code = input.code ?? (await ctx.sequences.next(PRODUCT_SEQUENCE.code))
      await assertCodeFree(deps, code, 'code', {})
      const now = ctx.now().toISOString()
      const row: TemplateRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        code,
        ...productColumns(input),
        tax_group_id: await defaultTaxGroup(deps, input),
        standard_cost: canCost ? (input.standardCost ?? null) : null,
        lifecycle: 'draft',
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.templates.insert(row)
      // Özelliksiz ürünün tek varyantı şablon koduyla açılır.
      const variant = newVariant(ctx, row, code, '', '')
      await deps.t.variants.insert(variant)
      if (input.custom) await ctx.customFields.set(TEMPLATE_RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource('product.template', row.id)
      ctx.publish(
        ProductCreatedV1,
        { variantId: variant.id, templateId: row.id, code, type: row.type },
        { aggregateId: row.id }
      )
      return detailFor(deps, ctx, row.id)
    },
  }

  const update: CommandHandlerRegistration<ProductInput & { id: string; version: number }, ProductDetailDto> = {
    command: UpdateProduct,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readProduct(r)
      r.done()
      return { ...withCustom(value, input), id, version }
    },
    async handle(input, ctx) {
      const before = await loadTemplate(deps, input.id, true)
      await checkProduct(deps, input, before.id)
      const canCost = await assertCost(ctx, input)
      const code = input.code ?? before.code
      if (code !== before.code) await assertCodeFree(deps, code, 'code', { templateId: before.id })
      const patch = {
        ...productColumns(input),
        code,
        standard_cost: canCost ? (input.standardCost ?? null) : before.standard_cost,
        is_active: (input.isActive ?? before.is_active === 1) ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const variants = await deps.t.variants.find({ template_id: before.id })
      // Kural 2 ve 4: tür ya da takip türü değişikliğini stok modülü onaylar.
      for (const field of ['type', 'tracking'] as const)
        if (patch[field] !== before[field])
          await ctx.extensions.require(ProductTypeChangeCheck, {
            templateId: before.id,
            variantIds: variants.map((v) => v.id),
            field,
          })
      const changed: string[] = []
      const diff: Record<string, { before: unknown; after: unknown }> = {}
      for (const [k, v] of Object.entries(patch)) {
        const name = FIELD_NAMES[k]
        if (!name || before[k as keyof TemplateRow] === v) continue
        changed.push(name)
        diff[k] = { before: before[k as keyof TemplateRow], after: v }
      }
      await deps.t.templates.updateVersioned({ id: before.id }, input.version, patch)
      // Özelliksiz ürünün varyant kodu şablon koduyla birlikte değişir.
      if (code !== before.code)
        for (const v of variants)
          if (v.combination === '' && v.code === before.code)
            await deps.t.variants.update({ id: v.id }, { code, updated_at: patch.updated_at, version: v.version + 1 })
      if (input.custom) {
        const was = await ctx.customFields.values(TEMPLATE_RESOURCE, before.id)
        const now = await ctx.customFields.set(TEMPLATE_RESOURCE, before.id, input.custom, { complete: true })
        for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
          if (JSON.stringify(was[key]) === JSON.stringify(now[key])) continue
          diff[`custom.${key}`] = { before: was[key] ?? null, after: now[key] ?? null }
          changed.push(`custom.${key}`)
        }
      }
      ctx.audit.resource('product.template', before.id, diff)
      if (changed.length > 0)
        ctx.publish(ProductUpdatedV1, { templateId: before.id, variantId: null, changed }, { aggregateId: before.id })
      return detailFor(deps, ctx, before.id)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteProduct,
    access: { permission: 'product.product.delete' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const t = await loadTemplate(deps, input.id, true)
      const variants = await deps.t.variants.find({ template_id: t.id })
      const variantIds = variants.map((v) => v.id)
      // Stok ve belge tutan modüller hareket görmüş ürün için "hayır" der (iş kuralı 5).
      await ctx.extensions.require(ProductDeleteCheck, { templateId: t.id, variantIds })
      for (const v of variants) {
        await deps.t.barcodes.delete({ variant_id: v.id })
        await deps.t.items.delete({ applies_to: 'variant', target_id: v.id })
        await ctx.customFields.remove(VARIANT_RESOURCE, v.id)
      }
      await deps.t.items.delete({ applies_to: 'template', target_id: t.id })
      for (const image of await deps.t.images.find({ template_id: t.id })) await ctx.files.hide(image.file_id)
      await deps.t.images.delete({ template_id: t.id })
      await deps.t.conversions.delete({ template_id: t.id })
      await deps.t.templateAttributes.delete({ template_id: t.id })
      await deps.t.variants.delete({ template_id: t.id })
      await ctx.customFields.remove(TEMPLATE_RESOURCE, t.id)
      await deps.t.templates.delete({ id: t.id })
      ctx.audit.resource('product.template', t.id, {
        code: { before: t.code, after: null },
        name: { before: t.name, after: null },
      })
    },
  }

  const setAttributes: CommandHandlerRegistration<
    { templateId: string; lines: Array<{ attributeId: string; valueIds: string[] }> },
    ProductDetailDto
  > = {
    command: SetProductAttributes,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const templateId = r.text('templateId', { required: true, pattern: ID }) ?? ''
      const raw = input && typeof input === 'object' ? (input as { lines?: unknown }).lines : undefined
      const lines: Array<{ attributeId: string; valueIds: string[] }> = []
      if (raw !== undefined && !Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('liste olmalı') })
      for (const [i, item] of (Array.isArray(raw) ? raw : []).entries()) {
        const l = new InputReader(item)
        const attributeId = l.text('attributeId', { required: true, pattern: ID }) ?? ''
        const valueIds = l.list('valueIds', { pattern: ID, max: 200 })
        if (valueIds.length === 0) l.issues.push({ path: 'valueIds', message: __('en az bir değer seçin') })
        if (lines.some((o) => o.attributeId === attributeId))
          l.issues.push({ path: 'attributeId', message: __('aynı özellik iki kez seçildi') })
        r.absorb(`lines[${i}]`, l)
        lines.push({ attributeId, valueIds })
      }
      r.done()
      return { templateId, lines }
    },
    async handle(input, ctx) {
      const t = await loadTemplate(deps, input.templateId, true)
      const issues: Array<{ path: string; message: string }> = []
      for (const [i, line] of input.lines.entries()) {
        if (!(await deps.t.attributes.findOne({ id: line.attributeId })))
          issues.push({ path: `lines[${i}].attributeId`, message: __('listede yok') })
        const own = new Set((await deps.t.values.find({ attribute_id: line.attributeId })).map((v) => v.id))
        if (line.valueIds.some((id) => !own.has(id)))
          issues.push({ path: `lines[${i}].valueIds`, message: __('bu özelliğe ait olmayan değer') })
      }
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      // Varyantı üretilmiş bir değer şablondan çıkarılamaz (kural 5).
      const keep = new Set(input.lines.flatMap((l) => l.valueIds))
      const variants = (await deps.t.variants.find({ template_id: t.id })).filter((v) => v.combination !== '')
      const used = new Set(variants.flatMap((v) => v.combination.split(',')))
      const usedAttributes = new Set(
        (await deps.t.templateAttributes.find({ template_id: t.id }))
          .filter((l) => used.has(l.value_id))
          .map((l) => l.attribute_id)
      )
      const removed = [...used].filter((id) => !keep.has(id))
      if (removed.length > 0) {
        const names = (await Promise.all(removed.map((id) => deps.t.values.findOne({ id })))).map((v) => v?.name ?? '?')
        throw new ConflictError(__('Bu değerlerle üretilmiş varyant var, çıkarılamaz: {names}.', { names: names.join(', ') }))
      }
      // Varyant üretildikten sonra yeni özellik eklenemez: eski varyantların kombinasyonu eksik kalır.
      const added = input.lines.filter((l) => !usedAttributes.has(l.attributeId))
      if (variants.length > 0 && added.length > 0)
        throw new ConflictError(
          __('Varyantları üretilmiş üründe yeni özellik eklenemez; mevcut özelliklere değer ekleyebilirsiniz.')
        )
      await deps.t.templateAttributes.delete({ template_id: t.id })
      for (const line of input.lines)
        for (const valueId of line.valueIds)
          await deps.t.templateAttributes.insert({
            company_id: ctx.companyId!,
            template_id: t.id,
            attribute_id: line.attributeId,
            value_id: valueId,
          })
      ctx.audit.resource('product.template', t.id, {
        attributes: { before: null, after: input.lines },
      })
      await touch(deps, ctx, t, 'attributes')
      return detailFor(deps, ctx, t.id)
    },
  }

  const generate: CommandHandlerRegistration<
    { templateId: string; combinations: string[][] },
    { created: number; product: ProductDetailDto }
  > = {
    command: GenerateVariants,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const templateId = r.text('templateId', { required: true, pattern: ID }) ?? ''
      const raw = input && typeof input === 'object' ? (input as { combinations?: unknown }).combinations : undefined
      const items = raw === undefined || raw === null ? [] : Array.isArray(raw) ? raw : [raw]
      const combinations: string[][] = []
      items.forEach((item, i) => {
        const ids = typeof item === 'string' ? item.split(',') : Array.isArray(item) ? item : null
        if (!ids || ids.length === 0 || ids.some((id) => typeof id !== 'string' || !ID.test(id)))
          r.issues.push({ path: `combinations[${i}]`, message: __('geçersiz kombinasyon') })
        else combinations.push(ids as string[])
      })
      if (combinations.length === 0) r.issues.push({ path: 'combinations', message: __('en az bir kombinasyon seçin') })
      if (combinations.length > MAX_COMBINATIONS)
        r.issues.push({ path: 'combinations', message: __('tek seferde en çok {MAX_COMBINATIONS} varyant', { MAX_COMBINATIONS }) })
      r.done()
      return { templateId, combinations }
    },
    async handle(input, ctx) {
      const t = await loadTemplate(deps, input.templateId, true)
      const lines = await deps.t.templateAttributes.find({ template_id: t.id })
      if (lines.length === 0)
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'combinations', message: __('önce ürünün özelliklerini seçin') },
        ])
      const [attributes, values] = await Promise.all([deps.t.attributes.find({}), deps.t.values.find({})])
      const attributeOrder = new Map(
        [...attributes]
          .sort((a, b) => a.sequence - b.sequence || a.name.localeCompare(b.name, 'tr'))
          .map((a, i) => [a.id, i])
      )
      const valueById = new Map(values.map((v) => [v.id, v]))
      const attributeName = new Map(attributes.map((a) => [a.id, a.name]))
      const settings = await loadSettings(deps)
      const lineOf = new Map(lines.map((l) => [l.value_id, l.attribute_id]))
      const attributeCount = new Set(lines.map((l) => l.attribute_id)).size
      const existing = await deps.t.variants.find({ template_id: t.id })
      const keys = new Set(existing.map((v) => v.combination))
      let created = 0
      for (const [i, combo] of input.combinations.entries()) {
        // Her özellikten tam bir değer (kural 5: kartezyen çarpımın bir elemanı).
        const attrs = combo.map((id) => lineOf.get(id))
        if (attrs.some((a) => !a) || new Set(attrs).size !== combo.length || combo.length !== attributeCount)
          throw new ValidationError(__('Geçersiz girdi'), [
            { path: `combinations[${i}]`, message: __('her özellikten bir değer içermeli') },
          ])
        const key = combinationKey(combo)
        if (keys.has(key)) continue
        const ordered = [...combo].sort(
          (a, b) => attributeOrder.get(lineOf.get(a)!)! - attributeOrder.get(lineOf.get(b)!)!
        )
        const code = variantCode(
          t.code,
          ordered.map((id) => ({ attribute: attributeName.get(lineOf.get(id)!) ?? '', code: valueById.get(id)!.code })),
          settings.variant_code_pattern
        )
        await assertCodeFree(deps, code, `combinations[${i}]`, {})
        const variant = newVariant(ctx, t, code, key, ordered.map((id) => valueById.get(id)!.name).join(', '))
        await deps.t.variants.insert(variant)
        keys.add(key)
        created++
        ctx.publish(
          ProductCreatedV1,
          { variantId: variant.id, templateId: t.id, code, type: t.type },
          { aggregateId: t.id }
        )
      }
      // Özelliksiz dönemden kalan tek varyant pasife alınır (hareket görmüş olabilir, silinmez).
      if (created > 0)
        for (const v of existing)
          if (v.combination === '' && v.is_active === 1)
            await deps.t.variants.update(
              { id: v.id },
              { is_active: 0, updated_at: ctx.now().toISOString(), version: v.version + 1 }
            )
      if (created > 0) {
        ctx.audit.resource('product.template', t.id, {
          variants: { before: existing.length, after: existing.length + created },
        })
        await deps.t.templates.update({ id: t.id }, { updated_at: ctx.now().toISOString(), version: t.version + 1 })
      }
      return { created, product: await detailFor(deps, ctx, t.id) }
    },
  }

  const updateVariant: CommandHandlerRegistration<
    { id: string; version: number; code?: string; weight?: string; isActive?: boolean },
    VariantDto
  > = {
    command: UpdateVariant,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const code = r.text('code', { max: 40 })?.toUpperCase()
      if (code && !PRODUCT_CODE.test(code))
        r.issues.push({ path: 'code', message: __('büyük harf, rakam, . - _ (en çok 40)') })
      const weight = decimal(r, 'weight')
      const isActive = r.bool('isActive')
      r.done()
      return {
        id,
        version,
        ...opt('code', code),
        ...opt('weight', weight),
        ...(isActive === undefined ? {} : { isActive }),
      }
    },
    async handle(input, ctx) {
      const before = await deps.t.variants.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Varyant bulunamadı.'))
      const t = await loadTemplate(deps, before.template_id)
      const code = input.code ?? before.code
      if (code !== before.code) await assertCodeFree(deps, code, 'code', { variantId: before.id })
      const patch = {
        code,
        weight: input.weight ?? null,
        is_active: (input.isActive ?? before.is_active === 1) ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.t.variants.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource('product.variant', before.id)
      ctx.publish(
        ProductUpdatedV1,
        { templateId: t.id, variantId: before.id, changed: ['variant'] },
        { aggregateId: t.id }
      )
      const primary = await deps.t.barcodes.findOne({ variant_id: before.id, is_primary: 1 })
      return toVariant(t, { ...before, ...patch, version }, primary?.barcode ?? null)
    },
  }

  const saveBarcode: CommandHandlerRegistration<
    { variantId: string; barcode: string; type: BarcodeTypeDto; uomCode?: string; qty?: string; isPrimary?: boolean },
    BarcodeDto
  > = {
    command: SaveBarcode,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const type = r.text('type', { required: true }) ?? ''
      if (type && !BARCODE_TYPES.includes(type as BarcodeTypeDto))
        r.issues.push({ path: 'type', message: __('geçersiz değer') })
      const barcode = (r.text('barcode', { required: true, max: 48 }) ?? '').replace(/\s+/g, '')
      // Kural 1: EAN-13/EAN-8/UPC kontrol hanesi.
      const issue =
        barcode && BARCODE_TYPES.includes(type as BarcodeTypeDto)
          ? barcodeError(type as BarcodeTypeDto, barcode)
          : undefined
      if (issue) r.issues.push({ path: 'barcode', message: issue })
      const uomCode = r.text('uomCode', { pattern: UNIT, patternMessage: __('birim kodu') })
      const qty = decimal(r, 'qty')
      const isPrimary = r.bool('isPrimary')
      r.done()
      return {
        variantId,
        barcode,
        type: type as BarcodeTypeDto,
        ...opt('uomCode', uomCode),
        ...opt('qty', qty),
        ...(isPrimary ? { isPrimary } : {}),
      }
    },
    async handle(input, ctx) {
      const v = await deps.t.variants.findOne({ id: input.variantId })
      if (!v) throw new NotFoundError(__('Varyant bulunamadı.'))
      const t = await loadTemplate(deps, v.template_id, true)
      const same = await deps.t.barcodes.findOne({ barcode: input.barcode })
      if (same) {
        const owner = await deps.t.variants.findOne({ id: same.variant_id })
        throw new ConflictError(__('Bu barkod başka bir üründe kayıtlı: {code}.', { code: owner?.code ?? '?' }), {
          details: { variantId: same.variant_id },
        })
      }
      if (input.uomCode && !(await ratiosOf(deps, t)).has(input.uomCode))
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'uomCode', message: __('bu ürün için çevrimi tanımlı bir birim seçin') },
        ])
      const others = await deps.t.barcodes.find({ variant_id: v.id })
      const isPrimary = input.isPrimary || others.length === 0
      if (isPrimary) await deps.t.barcodes.update({ variant_id: v.id }, { is_primary: 0 })
      const row: BarcodeRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        variant_id: v.id,
        barcode: input.barcode,
        type: input.type,
        uom_code: input.uomCode && input.uomCode !== t.uom_code ? input.uomCode : null,
        qty: input.qty ?? '1',
        is_primary: isPrimary ? 1 : 0,
        created_at: ctx.now().toISOString(),
      }
      await deps.t.barcodes.insert(row)
      ctx.audit.resource('product.template', t.id, { barcode: { before: null, after: row.barcode } })
      await touch(deps, ctx, t, 'barcodes', v.id)
      return toBarcode(row)
    },
  }

  const removeBarcode: CommandHandlerRegistration<{ id: string }, void> = {
    command: RemoveBarcode,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const b = await deps.t.barcodes.findOne({ id: input.id })
      if (!b) throw new NotFoundError(__('Barkod bulunamadı.'))
      const v = (await deps.t.variants.findOne({ id: b.variant_id }))!
      const t = await loadTemplate(deps, v.template_id, true)
      await deps.t.barcodes.delete({ id: b.id })
      // Birincil silinirse kalan ilk barkod birincil olur.
      if (b.is_primary === 1) {
        const next = (await deps.t.barcodes.find({ variant_id: v.id }, { orderBy: [['created_at', 'asc']] }))[0]
        if (next) await deps.t.barcodes.update({ id: next.id }, { is_primary: 1 })
      }
      ctx.audit.resource('product.template', t.id, { barcode: { before: b.barcode, after: null } })
      await touch(deps, ctx, t, 'barcodes', v.id)
    },
  }

  const saveConversion: CommandHandlerRegistration<
    { templateId: string; fromUomCode: string; toUomCode: string; factor: string },
    UomConversionDto
  > = {
    command: SaveUomConversion,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const templateId = r.text('templateId', { required: true, pattern: ID }) ?? ''
      const fromUomCode = r.text('fromUomCode', { required: true, pattern: UNIT, patternMessage: __('birim kodu') }) ?? ''
      const toUomCode = r.text('toUomCode', { required: true, pattern: UNIT, patternMessage: __('birim kodu') }) ?? ''
      if (fromUomCode && fromUomCode === toUomCode)
        r.issues.push({ path: 'toUomCode', message: __('iki birim farklı olmalı') })
      const factor = r.text('factor', { required: true, max: 20 }) ? decimal(r, 'factor') : undefined
      r.done()
      return { templateId, fromUomCode, toUomCode, factor: factor ?? '' }
    },
    async handle(input, ctx) {
      const t = await loadTemplate(deps, input.templateId, true)
      const units = await unitMap(deps)
      const issues: Array<{ path: string; message: string }> = []
      if (!units.has(input.fromUomCode)) issues.push({ path: 'fromUomCode', message: __('birim listesinde yok') })
      if (!units.has(input.toUomCode)) issues.push({ path: 'toUomCode', message: __('birim listesinde yok') })
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const all = await deps.t.conversions.find({ template_id: t.id })
      const self = all.find(
        (c) =>
          (c.from_uom_code === input.fromUomCode && c.to_uom_code === input.toUomCode) ||
          (c.from_uom_code === input.toUomCode && c.to_uom_code === input.fromUomCode)
      )
      const rest = all.filter((c) => c.id !== self?.id)
      const known = await ratiosOf(deps, t, units, rest)
      if (known.has(input.fromUomCode) && known.has(input.toUomCode))
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'toUomCode', message: __('bu iki birim zaten birbirine çevrilebiliyor') },
        ])
      if (!known.has(input.fromUomCode) && !known.has(input.toUomCode))
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'toUomCode', message: __('birimlerden biri stok birimine çevrilebilmeli') },
        ])
      if (self) await deps.t.conversions.delete({ id: self.id })
      const row: ConversionRow = {
        id: self?.id ?? ctx.newId(),
        company_id: ctx.companyId!,
        template_id: t.id,
        from_uom_code: input.fromUomCode,
        to_uom_code: input.toUomCode,
        factor: input.factor,
        created_at: self?.created_at ?? ctx.now().toISOString(),
      }
      await deps.t.conversions.insert(row)
      ctx.audit.resource('product.template', t.id, {
        conversion: {
          before: self ? `1 ${self.from_uom_code} = ${self.factor} ${self.to_uom_code}` : null,
          after: `1 ${row.from_uom_code} = ${row.factor} ${row.to_uom_code}`,
        },
      })
      await touch(deps, ctx, t, 'conversions')
      return toConversion(row)
    },
  }

  const removeConversion: CommandHandlerRegistration<{ id: string }, void> = {
    command: RemoveUomConversion,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const c = await deps.t.conversions.findOne({ id: input.id })
      if (!c) throw new NotFoundError(__('Çevrim bulunamadı.'))
      const t = await loadTemplate(deps, c.template_id, true)
      const rest = (await deps.t.conversions.find({ template_id: t.id })).filter((o) => o.id !== c.id)
      const ratios = await ratiosOf(deps, t, undefined, rest)
      // Kural 3: kullanılan bir birimin çevrimi kaldırılamaz.
      const variants = await deps.t.variants.find({ template_id: t.id })
      const barcodeUnits = (await Promise.all(variants.map((v) => deps.t.barcodes.find({ variant_id: v.id }))))
        .flat()
        .map((b) => b.uom_code)
        .filter((u): u is string => !!u)
      const lost = [...new Set([t.sale_uom_code, t.purchase_uom_code, ...barcodeUnits])].filter((u) => !ratios.has(u))
      if (lost.length > 0)
        throw new ConflictError(
          __('Bu çevrim kaldırılırsa {lost} birimi stok birimine çevrilemez; önce o birimi kullanan alanı değiştirin.', { lost: lost.join(', ') })
        )
      await deps.t.conversions.delete({ id: c.id })
      ctx.audit.resource('product.template', t.id, {
        conversion: { before: `1 ${c.from_uom_code} = ${c.factor} ${c.to_uom_code}`, after: null },
      })
      await touch(deps, ctx, t, 'conversions')
    },
  }

  return [
    create,
    update,
    remove,
    setAttributes,
    generate,
    updateVariant,
    saveBarcode,
    removeBarcode,
    saveConversion,
    removeConversion,
  ]
}
