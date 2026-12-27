/**
 * Toplu fiyat güncelleme (Modül Kitapçığı product, v1.1): bir listenin sabit fiyatlı satırları kategori ve markaya
 * göre süzülür, yüzde ya da tutarla değişir. Tarih verilirse eski fiyat bir gün önce biter, yenisi o gün başlar.
 * Önizleme ile uygulama aynı planı kurar; arada liste değiştiyse uygulama durur.
 */
import { ConflictError, NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ApplyPriceUpdate,
  PreviewPriceUpdate,
  PriceChangedV1,
  type PriceUpdateInput,
  type PriceUpdatePreviewDto,
} from '../contracts/index.ts'
import { changedPrice, normalizePercent, ROUND_STEPS } from '../domain/price-formula.ts'
import { formatRatio, parseDecimal } from '../domain/product.ts'
import { opt, PRICE_MANAGE, type ProductDeps } from './deps.ts'
import { DATE, notifyPrice, targetLabels } from './pricing.ts'
import type { PricelistItemRow, PricelistRow } from './rows.ts'

const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

interface Change {
  readonly row: PricelistItemRow
  readonly price: string
  /** Eski satır bu tarihte kapanır, yeni satır açılır; değilse satır yerinde değişir */
  readonly split: boolean
}

interface Plan {
  readonly changes: Change[]
  readonly formulas: number
  readonly negative: PricelistItemRow[]
  readonly stamp: string
}

function readUpdate(input: unknown): PriceUpdateInput {
  const r = new InputReader(input)
  const pricelistId = r.text('pricelistId', { required: true, pattern: ID }) ?? ''
  const mode = r.text('mode', { required: true }) ?? ''
  if (mode && mode !== 'percent' && mode !== 'amount') r.issues.push({ path: 'mode', message: __('geçersiz değer') })
  const raw = r.text('value', { required: true, max: 20 }) ?? ''
  const amount = raw ? parseDecimal(raw, 4) : undefined
  const value = mode === 'percent' ? (raw ? normalizePercent(raw) : undefined) : amount && formatRatio(amount, 4)
  if (raw && !value) r.issues.push({ path: 'value', message: mode === 'percent' ? __('−100 ile 1000 arasında, en çok 4 ondalık') : __('sayı (en çok 4 ondalık)') })
  else if (amount && amount.n === 0n) r.issues.push({ path: 'value', message: __('sıfırdan farklı olmalı') })
  const roundTo = r.text('roundTo') ?? ''
  if (!(ROUND_STEPS as readonly string[]).includes(roundTo)) r.issues.push({ path: 'roundTo', message: __('geçersiz değer') })
  const validFrom = r.text('validFrom', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const out = {
    pricelistId,
    mode: mode as PriceUpdateInput['mode'],
    value: value ?? '0',
    roundTo,
    ...opt('categoryId', r.text('categoryId', { pattern: ID })),
    ...opt('brandId', r.text('brandId', { pattern: ID })),
    ...opt('validFrom', validFrom),
    ...opt('stamp', r.text('stamp', { max: 60 })),
  }
  r.done()
  return out
}

async function planOf(deps: ProductDeps, list: PricelistRow, input: PriceUpdateInput): Promise<Plan> {
  const items = await deps.t.items.find({ pricelist_id: list.id })
  const stamp = `${items.length}:${items.map((i) => i.updated_at).sort().at(-1) ?? ''}`
  const [templates, variants, categories] = await Promise.all([
    deps.t.templates.find({}),
    deps.t.variants.find({}),
    deps.t.categories.find({}),
  ])
  // Seçilen kategori alt kategorileriyle birlikte alınır.
  const inside = new Set(input.categoryId ? [input.categoryId] : [])
  for (let grew = inside.size > 0; grew; ) {
    grew = false
    for (const c of categories)
      if (c.parent_id && inside.has(c.parent_id) && !inside.has(c.id)) {
        inside.add(c.id)
        grew = true
      }
  }
  const template = new Map(templates.map((t) => [t.id, t]))
  const templateOf = new Map(variants.map((v) => [v.id, template.get(v.template_id)]))
  const matches = (i: PricelistItemRow) => {
    if (!input.categoryId && !input.brandId) return true
    if (i.applies_to === 'all') return false
    if (i.applies_to === 'category') return !input.brandId && inside.has(i.target_id!)
    const t = i.applies_to === 'template' ? template.get(i.target_id!) : templateOf.get(i.target_id!)
    if (!t) return false
    return (!input.categoryId || (t.category_id !== null && inside.has(t.category_id))) && (!input.brandId || t.brand_id === input.brandId)
  }
  const from = input.validFrom ?? ''
  const plan = { changes: [] as Change[], formulas: 0, negative: [] as PricelistItemRow[], stamp }
  for (const row of items) {
    if (!matches(row) || (from && row.valid_to && row.valid_to < from)) continue
    if (row.basis !== 'fixed') {
      plan.formulas++
      continue
    }
    const price = changedPrice(row.price, input)
    if (price === undefined) plan.negative.push(row)
    else if (price !== formatRatio(parseDecimal(row.price)!, 4)) plan.changes.push({ row, price, split: from !== '' && row.valid_from < from })
  }
  return plan
}

export function priceUpdateQueryHandlers(deps: ProductDeps) {
  const preview: QueryHandlerRegistration<PriceUpdateInput, PriceUpdatePreviewDto> = {
    query: PreviewPriceUpdate,
    access: PRICE_MANAGE,
    validate: readUpdate,
    async handle(input) {
      const list = await deps.t.pricelists.findOne({ id: input.pricelistId })
      if (!list) throw new NotFoundError(__('Fiyat listesi bulunamadı.'))
      const [plan, label] = [await planOf(deps, list, input), await targetLabels(deps)]
      return {
        currencyCode: list.currency_code,
        rows: plan.changes
          .map(({ row, price }) => ({
            itemId: row.id,
            targetLabel: label(row.applies_to, row.target_id),
            minQty: row.min_qty,
            uomCode: row.uom_code,
            oldPrice: row.price,
            newPrice: price,
            validFrom: row.valid_from,
            validTo: row.valid_to,
          }))
          .sort((a, b) => a.targetLabel.localeCompare(b.targetLabel, 'tr') || Number(a.minQty) - Number(b.minQty)),
        formulaCount: plan.formulas,
        negative: plan.negative.map((r) => label(r.applies_to, r.target_id)),
        stamp: plan.stamp,
      }
    },
  }
  return [preview]
}

export function priceUpdateCommandHandlers(deps: ProductDeps) {
  const apply: CommandHandlerRegistration<PriceUpdateInput, { updated: number }> = {
    command: ApplyPriceUpdate,
    access: PRICE_MANAGE,
    validate: readUpdate,
    async handle(input, ctx) {
      const list = await deps.t.pricelists.lockForUpdate({ id: input.pricelistId })
      if (!list) throw new NotFoundError(__('Fiyat listesi bulunamadı.'))
      const plan = await planOf(deps, list, input)
      if (input.stamp && input.stamp !== plan.stamp)
        throw new ConflictError(__('Fiyat listesi önizlemeden sonra değişti; yeniden önizleyin.'))
      if (plan.negative.length) throw new ConflictError(__('{count} satırda fiyat sıfırın altına düşüyor.', { count: plan.negative.length }))
      if (!plan.changes.length) throw new ConflictError(__('Bu seçimle değişecek fiyat yok.'))
      const now = ctx.now().toISOString()
      const diff: Record<string, { before: unknown; after: unknown }> = {}
      for (const { row, price, split } of plan.changes) {
        const next: PricelistItemRow = split
          ? { ...row, id: ctx.newId(), price, valid_from: input.validFrom!, created_at: now, updated_at: now }
          : { ...row, price, updated_at: now }
        if (split) {
          await deps.t.items.update({ id: row.id }, { valid_to: dayBefore(input.validFrom!), updated_at: now })
          await deps.t.items.insert(next)
        } else await deps.t.items.update({ id: row.id }, { price, updated_at: now })
        diff[`item.${next.id}`] = { before: row.price, after: price }
        ctx.publish(
          PriceChangedV1,
          {
            pricelistId: list.id,
            itemId: next.id,
            appliesTo: next.applies_to,
            targetId: next.target_id,
            oldPrice: row.price,
            newPrice: price,
            validFrom: next.valid_from,
            validTo: next.valid_to,
          },
          { aggregateId: list.id }
        )
      }
      ctx.audit.resource('product.pricelist', list.id, diff)
      await notifyPrice(deps, ctx, list, sourceText('Toplu güncelleme: {count} fiyat değişti.', { count: plan.changes.length }))
      return { updated: plan.changes.length }
    },
  }
  return [apply]
}
