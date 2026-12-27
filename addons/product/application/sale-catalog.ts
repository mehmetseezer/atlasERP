/**
 * Mağaza kasasının çevrim dışı kataloğu: bir fiyat listesinde fiyatı olan satılabilir ürünler, barkodları, bir birimlik
 * fiyatları ve satış vergileriyle. Fiyat, `ResolvePrice` ile aynı kurala göre bulunur.
 */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListSaleCatalog, type SaleCatalogItemDto } from '../contracts/index.ts'
import { formatRatio, ratio, type Ratio } from '../domain/product.ts'
import { READ, type ProductDeps } from './deps.ts'
import { DATE, costOf, findPrice, saleVat, unavailable } from './pricing.ts'
import { ratiosOf, unitMap, variantName } from './products.ts'
import type { BarcodeRow } from './rows.ts'
import { idList } from './settings.ts'

const groupBy = <T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> => {
  const map = new Map<string, T[]>()
  for (const row of rows) map.set(key(row), [...(map.get(key(row)) ?? []), row])
  return map
}

export function saleCatalogQueryHandlers(deps: ProductDeps) {
  const catalog: QueryHandlerRegistration<{ pricelistId: string; date: string }, SaleCatalogItemDto[]> = {
    query: ListSaleCatalog,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const pricelistId = r.text('pricelistId', { required: true, pattern: ID }) ?? ''
      const date = r.text('date', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      r.done()
      return { pricelistId, date }
    },
    async handle({ pricelistId, date }) {
      const list = await deps.t.pricelists.findOne({ id: pricelistId, is_active: 1 })
      if (!list) throw new NotFoundError(__('Fiyat listesi bulunamadı.'))
      const [templates, variants, lists, items, categories, groups, units, conversions, barcodes] = await Promise.all([
        deps.t.templates.find({ is_active: 1 }),
        deps.t.variants.find({ is_active: 1 }),
        deps.t.pricelists.find({}),
        deps.t.items.find({}),
        deps.t.categories.find({}),
        deps.t.taxGroups.find({}),
        unitMap(deps),
        deps.t.conversions.find({}),
        deps.t.barcodes.find({}),
      ])
      const categoryById = new Map(categories.map((c) => [c.id, c]))
      const chainOf = (id: string | null): string[] => {
        const chain: string[] = []
        for (let at = id; at && !chain.includes(at); at = categoryById.get(at)?.parent_id ?? null) chain.push(at)
        return chain
      }
      const taxesOf = new Map(groups.map((g) => [g.id, idList(g.sale_tax_ids)]))
      // Formüllü fiyat başka listeden, maliyetten ve KDV oranından beslenir.
      const listById = new Map(lists.map((l) => [l.id, l]))
      const vatOf = new Map<string, Ratio>()
      for (const [id, taxIds] of taxesOf) vatOf.set(id, await saleVat(deps, taxIds, date))
      const barcodesOf = groupBy(barcodes, (b) => b.variant_id)
      const conversionsOf = groupBy(conversions, (c) => c.template_id)
      const byTemplate = new Map(templates.map((t) => [t.id, t]))
      const out: SaleCatalogItemDto[] = []
      for (const v of variants) {
        const t = byTemplate.get(v.template_id)
        if (!t || t.can_be_sold !== 1 || unavailable(t, v)) continue
        const ratios = await ratiosOf(deps, t, units, conversionsOf.get(t.id) ?? [])
        const categoryIds = chainOf(t.category_id)
        const priceIn = (uom: string): Ratio | undefined =>
          findPrice([list], items, {
            variantId: v.id,
            templateId: t.id,
            categoryIds,
            date,
            qty: ratio(1n, 1n),
            uom,
            saleUom: t.sale_uom_code,
            ratios,
            formula: { lists: listById, cost: costOf(t), vat: vatOf.get(t.tax_group_id ?? '') ?? ratio(0n, 1n) },
          })?.price
        const own: BarcodeRow[] = barcodesOf.get(v.id) ?? []
        const prices = [...new Set([t.sale_uom_code, ...own.map((b) => b.uom_code ?? t.uom_code)])].flatMap((uomCode) => {
          const price = priceIn(uomCode)
          return price ? [{ uomCode, price: formatRatio(price, 4) }] : []
        })
        if (!prices.length) continue
        out.push({
          variantId: v.id,
          code: v.code,
          name: variantName(t, v),
          category: t.category_id ? (categoryById.get(t.category_id)?.name ?? '') : '',
          tracking: t.tracking,
          saleUomCode: t.sale_uom_code,
          prices,
          includesTax: list.includes_tax === 1,
          currencyCode: list.currency_code,
          saleTaxIds: (t.tax_group_id && taxesOf.get(t.tax_group_id)) || [],
          barcodes: own.map((b) => ({ barcode: b.barcode, uomCode: b.uom_code ?? t.uom_code, qty: b.qty })),
        })
      }
      return out.sort((a, b) => a.name.localeCompare(b.name, 'tr'))
    },
  }
  return [catalog]
}
