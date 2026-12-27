/**
 * Ürün içe ve dışa aktarma (Modül Kitapçığı product, "Ekranlar": içe/dışa aktarma). Sütunlar iki
 * yönde aynıdır; dosya biçimi sunum katmanındadır. İçe aktarma ya hep ya hiç çalışır: bir satır
 * bile hatalıysa hiçbir kayıt yazılmaz ve hatalar satır numarasıyla döner. Maliyet aktarılmaz.
 */
import { ValidationError, __, translated, sourceText, spellings } from '@atlas/kernel'
import { foldTr, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ExportProducts,
  ImportProducts,
  ProductCreatedV1,
  ProductTypeChangeCheck,
  ProductUpdatedV1,
  type ProductExportDto,
  type ProductImportResultDto,
  type ProductImportRow,
  type ProductInput,
  type ProductTypeDto,
  type TrackingDto,
} from '../contracts/index.ts'
import type { ProductDeps } from './deps.ts'
import { PRODUCT_SEQUENCE, checkProduct, defaultTaxGroup, newVariant, productColumns, readProduct } from './products.ts'
import type { TemplateRow } from './rows.ts'

export const MAX_IMPORT_ROWS = 1000

export const PRODUCT_COLUMNS = [
  { key: 'code', label: sourceText('Kod') },
  { key: 'name', label: sourceText('Ad') },
  { key: 'type', label: sourceText('Tür') },
  { key: 'category', label: sourceText('Kategori kodu') },
  { key: 'brand', label: sourceText('Marka') },
  { key: 'uom', label: sourceText('Stok birimi') },
  { key: 'sale_uom', label: sourceText('Satış birimi') },
  { key: 'purchase_uom', label: sourceText('Alış birimi') },
  { key: 'tax_group', label: sourceText('Vergi grubu kodu') },
  { key: 'gtip', label: sourceText('GTİP') },
  { key: 'sold', label: sourceText('Satılır') },
  { key: 'purchased', label: sourceText('Satın alınır') },
  { key: 'manufactured', label: sourceText('Üretilir') },
  { key: 'tracking', label: sourceText('Takip') },
  { key: 'weight', label: sourceText('Ağırlık (kg)') },
  { key: 'volume', label: sourceText('Hacim (m³)') },
  { key: 'description', label: sourceText('Açıklama') },
  { key: 'active', label: sourceText('Etkin') },
] as const
export type ProductColumnKey = (typeof PRODUCT_COLUMNS)[number]['key']

const TYPE_TEXT: Record<string, ProductTypeDto> = {
  'stockable': 'stockable',
  'stoklu': 'stockable',
  'stoklu ürün': 'stockable',
  'consumable': 'consumable',
  'sarf': 'consumable',
  'sarf malzemesi': 'consumable',
  'service': 'service',
  'stocked': 'stockable',
  'hizmet': 'service',
}
const TYPE_LABEL: Record<ProductTypeDto, string> = translated({ stockable: 'Stoklu', consumable: 'Sarf', service: 'Hizmet' })
const TRACKING_TEXT: Record<string, TrackingDto> = {
  '': 'none',
  'none': 'none',
  'yok': 'none',
  'lot': 'lot',
  'parti': 'lot',
  'serial': 'serial',
  'seri': 'serial',
  'seri no': 'serial',
  'serial no': 'serial',
  'serial no.': 'serial',
}
const TRACKING_LABEL: Record<TrackingDto, string> = translated({ none: 'Yok', lot: 'Parti', serial: 'Seri no' })
const YES = new Set(['evet', 'e', '1', 'true', 'yes', 'y', 'etkin', 'active'])
const NO = new Set(['hayır', 'h', '0', 'false', 'no', 'n', 'pasif', 'inactive'])

export function columnKey(header: string): ProductColumnKey | undefined {
  const h = header.trim().toLocaleLowerCase('tr')
  return PRODUCT_COLUMNS.find((c) => c.key === h || spellings(c.label).includes(h))?.key
}

const yesNo = (v: number) => (v === 1 ? __('Evet') : __('Hayır'))
/** Excel formül koruması için dışa aktarmada eklenen `'` öneki geri alınır. */
const unprotect = (v: string) => (/^'[=+\-@]/.test(v) ? v.slice(1) : v)

type Issue = ProductImportResultDto['errors'][number]

export function transferQueryHandlers(deps: ProductDeps) {
  const exportProducts: QueryHandlerRegistration<{ includeInactive?: boolean }, ProductExportDto> = {
    query: ExportProducts,
    access: { permission: 'product.product.export' },
    validate(input) {
      const r = new InputReader(input)
      const includeInactive = r.bool('includeInactive')
      r.done()
      return includeInactive ? { includeInactive } : {}
    },
    async handle(input) {
      const [rows, categories, groups, brands] = await Promise.all([
        deps.t.templates.find({}, { orderBy: [['code', 'asc']] }),
        deps.t.categories.find({}),
        deps.t.taxGroups.find({}),
        deps.t.brands.find({}),
      ])
      const brand = new Map(brands.map((b) => [b.id, b.name]))
      const category = new Map(categories.map((c) => [c.id, c.code]))
      const group = new Map(groups.map((g) => [g.id, g.code]))
      return {
        columns: PRODUCT_COLUMNS.map((c) => ({ key: c.key, label: __(c.label) })),
        rows: rows
          .filter((t) => input.includeInactive || t.is_active === 1)
          .map((t): Record<ProductColumnKey, string> => ({
            code: t.code,
            name: t.name,
            type: TYPE_LABEL[t.type],
            category: t.category_id ? (category.get(t.category_id) ?? '') : '',
            brand: t.brand_id ? (brand.get(t.brand_id) ?? '') : '',
            uom: t.uom_code,
            sale_uom: t.sale_uom_code,
            purchase_uom: t.purchase_uom_code,
            tax_group: t.tax_group_id ? (group.get(t.tax_group_id) ?? '') : '',
            gtip: t.gtip_code,
            sold: yesNo(t.can_be_sold),
            purchased: yesNo(t.can_be_purchased),
            manufactured: yesNo(t.can_be_manufactured),
            tracking: TRACKING_LABEL[t.tracking],
            weight: t.weight ?? '',
            volume: t.volume ?? '',
            description: t.description,
            active: yesNo(t.is_active),
          })),
      }
    },
  }
  return [exportProducts]
}

export function transferCommandHandlers(deps: ProductDeps) {
  const importProducts: CommandHandlerRegistration<
    { rows: readonly ProductImportRow[]; dryRun?: boolean },
    ProductImportResultDto
  > = {
    command: ImportProducts,
    access: { permission: 'product.product.import' },
    validate(input) {
      const v = (input ?? {}) as { rows?: unknown; dryRun?: unknown }
      if (!Array.isArray(v.rows) || v.rows.some((r) => typeof r !== 'object' || r === null))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'rows', message: __('satır listesi olmalı') }])
      if (v.rows.length === 0) throw new ValidationError(__('Dosyada aktarılacak satır yok.'))
      if (v.rows.length > MAX_IMPORT_ROWS)
        throw new ValidationError(__('Bir dosyada en çok {MAX_IMPORT_ROWS} satır aktarılabilir ({count}).', { MAX_IMPORT_ROWS, count: v.rows.length }))
      return { rows: v.rows as ProductImportRow[], ...(v.dryRun === true ? { dryRun: true } : {}) }
    },
    async handle(input, ctx) {
      const [categories, groups, existing, variants, brands] = await Promise.all([
        deps.t.categories.find({}),
        deps.t.taxGroups.find({ is_active: 1 }),
        deps.t.templates.find({}),
        deps.t.variants.find({}),
        deps.t.brands.find({}),
      ])
      const brandByName = new Map(brands.map((b) => [foldTr(b.name), b.id]))
      const categoryByCode = new Map(categories.map((c) => [c.code.toUpperCase(), c.id]))
      const groupByCode = new Map(groups.map((g) => [g.code.toUpperCase(), g.id]))
      const byCode = new Map(existing.map((t) => [t.code, t]))
      const variantCodes = new Map(variants.map((v) => [v.code, v.template_id]))

      const errors: Issue[] = []
      const headers = new Set(input.rows.flatMap((r) => Object.keys(r)))
      const unknown = [...headers].filter((h) => h.trim() !== '' && !columnKey(h))
      if (unknown.length > 0)
        errors.push({ row: 1, field: __('başlık'), message: __('tanınmayan sütun: {unknown}', { unknown: unknown.join(', ') }) })
      for (const need of ['name', 'type', 'uom'] as const)
        if (![...headers].some((h) => columnKey(h) === need))
          errors.push({
            row: 1,
            field: __('başlık'),
            message: __('"{label}" sütunu yok', { label: __(PRODUCT_COLUMNS.find((c) => c.key === need)!.label) }),
          })

      const planned: Array<{ input: ProductInput; target?: TemplateRow }> = []
      const fileCodes = new Map<string, number>()
      for (const [index, raw] of input.rows.entries()) {
        const rowNo = index + 2 // 1. satır başlık
        const cells: Partial<Record<ProductColumnKey, string>> = {}
        for (const [h, v] of Object.entries(raw)) {
          const key = columnKey(h)
          if (key) cells[key] = unprotect(String(v ?? '').trim())
        }
        const cell = (k: ProductColumnKey) => cells[k] ?? ''
        const issue = (field: string, message: string) => errors.push({ row: rowNo, field, message })
        const flag = (k: ProductColumnKey, fallback: boolean) => {
          const t = cell(k).toLocaleLowerCase('tr')
          if (!t) return fallback
          if (YES.has(t)) return true
          if (NO.has(t)) return false
          issue(k, __('"Evet" ya da "Hayır" olmalı'))
          return fallback
        }
        const typeText = cell('type').toLocaleLowerCase('tr')
        const type = TYPE_TEXT[typeText]
        if (typeText && !type) issue('type', __('"Stoklu", "Sarf" ya da "Hizmet" olmalı'))
        const tracking = TRACKING_TEXT[cell('tracking').toLocaleLowerCase('tr')]
        if (!tracking) issue('tracking', __('"Yok", "Parti" ya da "Seri no" olmalı'))
        const categoryCode = cell('category').toUpperCase()
        const categoryId = categoryCode ? categoryByCode.get(categoryCode) : undefined
        if (categoryCode && !categoryId) issue('category', __('kategori bulunamadı ({categoryCode})', { categoryCode }))
        const brandName = cell('brand')
        const brandId = brandName ? brandByName.get(foldTr(brandName)) : undefined
        if (brandName && !brandId) issue('brand', __('marka bulunamadı ({brandName})', { brandName }))
        const groupCode = cell('tax_group').toUpperCase()
        const taxGroupId = groupCode ? groupByCode.get(groupCode) : undefined
        if (groupCode && !taxGroupId) issue('tax_group', __('etkin vergi grubu bulunamadı ({groupCode})', { groupCode }))

        const reader = new InputReader({
          code: cell('code'),
          name: cell('name'),
          description: cell('description'),
          type: type ?? (typeText ? 'stockable' : ''),
          categoryId: categoryId ?? '',
          brandId: brandId ?? '',
          uomCode: cell('uom').toUpperCase(),
          saleUomCode: cell('sale_uom').toUpperCase(),
          purchaseUomCode: cell('purchase_uom').toUpperCase(),
          gtipCode: cell('gtip'),
          tracking: tracking ?? 'none',
          weight: cell('weight'),
          volume: cell('volume'),
          taxGroupId: taxGroupId ?? '',
          canBeSold: flag('sold', true),
          canBePurchased: flag('purchased', true),
          canBeManufactured: flag('manufactured', false),
          isActive: flag('active', true),
        })
        const value = readProduct(reader)
        for (const i of reader.issues) issue(fieldKey(i.path), i.message)
        if (reader.issues.length > 0) continue

        const target = value.code ? byCode.get(value.code) : undefined
        if (value.code) {
          const prev = fileCodes.get(value.code)
          if (prev) issue('code', __('kod dosyada tekrar ediyor (satır {prev})', { prev }))
          else fileCodes.set(value.code, rowNo)
          const owner = variantCodes.get(value.code)
          if (!target && owner) issue('code', __('{code} kodu bir varyantta kullanılıyor', { code: value.code }))
        }
        try {
          await checkProduct(deps, value, target?.id)
        } catch (e) {
          if (!(e instanceof ValidationError)) throw e
          for (const i of e.issues ?? []) issue(fieldKey(i.path), i.message)
          continue
        }
        planned.push({ input: value, ...(target ? { target } : {}) })
      }

      const now = ctx.now().toISOString()
      const hasBrand = [...headers].some((h) => columnKey(h) === 'brand')
      const patchFor = (target: TemplateRow, value: ProductInput) => ({
        ...productColumns(value),
        // Sütunu olmayan eski dosya markayı silmez.
        brand_id: hasBrand ? (value.brandId ?? null) : target.brand_id,
        tax_group_id: value.taxGroupId ?? target.tax_group_id,
        is_active: value.isActive === false ? 0 : 1,
      })
      const changedOf = (target: TemplateRow, value: ProductInput) =>
        Object.entries(patchFor(target, value))
          .filter(([k, v]) => target[k as keyof TemplateRow] !== v)
          .map(([k]) => k)
      const changes = new Map(planned.filter((p) => p.target).map((p) => [p, changedOf(p.target!, p.input)]))
      const created = planned.filter((p) => !p.target).length
      const updated = [...changes.values()].filter((names) => names.length > 0).length
      const unchanged = changes.size - updated
      const label = (f: string) => __(PRODUCT_COLUMNS.find((c) => c.key === f)?.label ?? f)
      if (errors.length > 0)
        return { created: 0, updated: 0, unchanged: 0, errors: errors.map((e) => ({ ...e, field: label(e.field) })) }
      if (input.dryRun) return { created, updated, unchanged, errors }

      for (const p of planned) {
        if (p.target) {
          const names = changes.get(p)!
          if (names.length === 0) continue
          const patch = patchFor(p.target, p.input)
          const own = variants.filter((v) => v.template_id === p.target!.id)
          for (const field of ['type', 'tracking'] as const)
            if (patch[field] !== p.target[field])
              await ctx.extensions.require(ProductTypeChangeCheck, {
                templateId: p.target.id,
                variantIds: own.map((v) => v.id),
                field,
              })
          await deps.t.templates.update(
            { id: p.target.id },
            { ...patch, updated_at: now, version: p.target.version + 1 }
          )
          ctx.publish(
            ProductUpdatedV1,
            { templateId: p.target.id, variantId: null, changed: names },
            { aggregateId: p.target.id }
          )
          continue
        }
        const code = p.input.code ?? (await ctx.sequences.next(PRODUCT_SEQUENCE.code))
        const row: TemplateRow = {
          id: ctx.newId(),
          company_id: ctx.companyId!,
          code,
          ...productColumns(p.input),
          tax_group_id: await defaultTaxGroup(deps, p.input),
          standard_cost: null,
          lifecycle: 'draft',
          is_active: p.input.isActive === false ? 0 : 1,
          version: 1,
          created_at: now,
          updated_at: now,
        }
        await deps.t.templates.insert(row)
        const variant = newVariant(ctx, row, code, '', '')
        await deps.t.variants.insert(variant)
        ctx.publish(
          ProductCreatedV1,
          { variantId: variant.id, templateId: row.id, code, type: row.type },
          { aggregateId: row.id }
        )
      }
      ctx.audit.resource('product.template-import', `${created}+${updated}`)
      return { created, updated, unchanged, errors: [] }
    },
  }
  return [importProducts]
}

const FIELD_KEYS: Record<string, string> = {
  categoryId: 'category',
  brandId: 'brand',
  uomCode: 'uom',
  saleUomCode: 'sale_uom',
  purchaseUomCode: 'purchase_uom',
  gtipCode: 'gtip',
  taxGroupId: 'tax_group',
  canBeSold: 'sold',
  canBePurchased: 'purchased',
  canBeManufactured: 'manufactured',
  isActive: 'active',
}
const fieldKey = (path: string) => FIELD_KEYS[path] ?? path
