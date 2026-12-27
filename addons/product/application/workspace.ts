/**
 * Ürün çalışma alanı (Modül Kitapçığı product, "Ekranlar"): taslak ürünler, eksik bilgili
 * ürünler, fiyatı olmayan satılabilir ürünler ve son eklenenler.
 */
import { __ } from '@atlas/kernel'
import { localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetProductWorkspace, type ProductWorkspaceDto, type WorkspaceProductDto } from '../contracts/index.ts'
import { READ, type ProductDeps } from './deps.ts'
import { inRange } from './pricing.ts'
import type { CategoryRow, TemplateRow } from './rows.ts'

const LIMIT = 10

/** Eksik bilgi: vergi grubu, kategori; stoklu/sarf üründe barkod. */
export function missingOf(t: TemplateRow, hasBarcode: boolean): string[] {
  const missing: string[] = []
  if (!t.tax_group_id) missing.push(__('Vergi grubu'))
  if (!t.category_id) missing.push(__('Kategori'))
  if (t.type !== 'service' && !hasBarcode) missing.push(__('Barkod'))
  return missing
}

export function workspaceQueryHandlers(deps: ProductDeps) {
  const workspace: QueryHandlerRegistration<Record<string, never>, ProductWorkspaceDto> = {
    query: GetProductWorkspace,
    access: READ,
    async handle(_input, ctx) {
      const [templates, variants, barcodes, categories, lists, items] = await Promise.all([
        deps.t.templates.find({ is_active: 1 }),
        deps.t.variants.find({}),
        deps.t.barcodes.find({}),
        deps.t.categories.find({}),
        deps.t.pricelists.find({ is_active: 1 }),
        deps.t.items.find({}),
      ])
      const now = ctx.now()
      const today = localDate(now)
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()

      const variantTemplate = new Map(variants.map((v) => [v.id, v.template_id]))
      const withBarcode = new Set(barcodes.map((b) => variantTemplate.get(b.variant_id)))

      // Fiyat: geçerli listelerin bugün geçerli satırları; herhangi bir düzeyde satır varsa fiyatlıdır.
      const liveLists = new Set(lists.filter((l) => inRange(today, l.valid_from, l.valid_to)).map((l) => l.id))
      const live = items.filter((i) => liveLists.has(i.pricelist_id) && inRange(today, i.valid_from, i.valid_to))
      const forAll = live.some((i) => i.applies_to === 'all')
      const targets = new Set(live.filter((i) => i.applies_to !== 'all').map((i) => `${i.applies_to}:${i.target_id}`))
      const parent = new Map(categories.map((c: CategoryRow) => [c.id, c.parent_id]))
      const priced = (t: TemplateRow) => {
        if (forAll || targets.has(`template:${t.id}`)) return true
        if (variants.some((v) => v.template_id === t.id && targets.has(`variant:${v.id}`))) return true
        const seen = new Set<string>()
        for (let at = t.category_id; at && !seen.has(at); at = parent.get(at) ?? null) {
          if (targets.has(`category:${at}`)) return true
          seen.add(at)
        }
        return false
      }

      const dto = (t: TemplateRow, missing: string[] = []): WorkspaceProductDto => ({
        id: t.id,
        code: t.code,
        name: t.name,
        type: t.type,
        lifecycle: t.lifecycle,
        createdAt: t.created_at,
        missing,
      })
      const byCode = (a: TemplateRow, b: TemplateRow) => a.code.localeCompare(b.code, 'tr')

      const draft = templates.filter((t) => t.lifecycle === 'draft').sort(byCode)
      const missing = templates
        .filter((t) => t.lifecycle !== 'obsolete')
        .map((t) => ({ t, missing: missingOf(t, withBarcode.has(t.id)) }))
        .filter((x) => x.missing.length > 0)
        .sort((a, b) => byCode(a.t, b.t))
      const unpriced = templates
        .filter((t) => t.can_be_sold === 1 && (t.lifecycle === 'active' || t.lifecycle === 'phase_out') && !priced(t))
        .sort(byCode)
      const recent = [...templates].sort((a, b) => b.created_at.localeCompare(a.created_at))

      return {
        counts: {
          active: templates.filter((t) => t.lifecycle === 'active').length,
          draft: draft.length,
          missing: missing.length,
          unpriced: unpriced.length,
          newThisMonth: templates.filter((t) => t.created_at >= monthStart).length,
        },
        draft: draft.slice(0, LIMIT).map((t) => dto(t)),
        missing: missing.slice(0, LIMIT).map((x) => dto(x.t, x.missing)),
        unpriced: unpriced.slice(0, LIMIT).map((t) => dto(t)),
        recent: recent.slice(0, LIMIT).map((t) => dto(t)),
      }
    },
  }
  return [workspace]
}
