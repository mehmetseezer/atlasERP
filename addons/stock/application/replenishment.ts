/**
 * Yeniden sipariş kuralları (iş kuralı 12): beklenen stok en az miktarın altına inince en çok miktara tamamlayan öneri.
 * Beklenen stok ihtiyaç planlamasıyla aynı kaynaktan hesaplanır; ikisi aynı ürün için farklı sonuç vermez.
 */
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListReplenishment, ReorderSuggestedV1, RunReplenishment, type ReorderRuleRoute, type ReplenishmentRowDto } from '../contracts/index.ts'
import { QTY, format, parse, rescale } from '../domain/decimal.ts'
import { suggestQty } from '../domain/replenishment.ts'
import { ORDER_REQUEST, type StockDeps } from './deps.ts'
import { expectedSupplies, planningData } from './planning.ts'

/** Kural miktarları ölçek 4'e kadar saklanır; stok ölçeği 3'tür. */
export const ruleQty = (text: string | null) => (text ? rescale(parse(text, 4), 4, QTY) : 0n)

async function rowsOf(deps: StockDeps, ctx: Pick<HandlerContext, 'now' | 'extensions'>, warehouseId?: string): Promise<ReplenishmentRowDto[]> {
  const rules = await deps.t.reorderRules.find({ active: 1, ...(warehouseId ? { warehouse_id: warehouseId } : {}) })
  if (!rules.length) return []
  const data = await planningData(deps, ctx, warehouseId)
  // Taslaktaki ikmal önerisi yolda sayılmaz: yeni öneri onun miktarını günceller.
  const drafts = new Set((await expectedSupplies(deps, ctx)).supplies.filter((s) => s.fromSuggestion).map((s) => `${s.source.type}|${s.source.id}`))
  const warehouses = new Map((await deps.t.warehouses.find()).map((w) => [w.id, w]))
  const sum = (items: ReadonlyArray<{ variantId: string; warehouseId: string; qty: string }>, variantId: string, at: string) =>
    items.filter((i) => i.variantId === variantId && i.warehouseId === at).reduce((a, i) => a + parse(i.qty, QTY), 0n)
  const incoming = data.flows.filter((f) => f.direction === 'in' && !(f.kind === 'expected' && drafts.has(`${f.source.type}|${f.source.id}`)))
  const outgoing = data.flows.filter((f) => f.direction === 'out')
  const out: ReplenishmentRowDto[] = []
  for (const rule of rules) {
    const w = warehouses.get(rule.warehouse_id)
    const p = await deps.catalog.product(rule.variant_id)
    if (!w || w.is_active !== 1 || p?.type !== 'stockable') continue
    const [onHand, plus, minus] = [data.onHand, incoming, outgoing].map((x) => sum(x, rule.variant_id, w.id)) as [bigint, bigint, bigint]
    const projected = onHand + plus - minus
    out.push({
      ruleId: rule.id,
      variantId: rule.variant_id,
      variantCode: p.code,
      variantName: p.name,
      uomCode: p.uomCode,
      warehouseId: w.id,
      warehouseCode: w.code,
      route: rule.route as ReorderRuleRoute,
      minQty: format(ruleQty(rule.min_qty), QTY),
      maxQty: format(ruleQty(rule.max_qty), QTY),
      onHand: format(onHand, QTY),
      incoming: format(plus, QTY),
      outgoing: format(minus, QTY),
      projected: format(projected, QTY),
      suggested: format(suggestQty(projected, ruleQty(rule.min_qty), ruleQty(rule.max_qty), ruleQty(rule.multiple_qty)), QTY),
    })
  }
  return out.sort((a, b) => Number(parse(b.suggested, QTY) > 0n) - Number(parse(a.suggested, QTY) > 0n) || a.variantCode.localeCompare(b.variantCode))
}

export function replenishmentQueryHandlers(deps: StockDeps) {
  const list: QueryHandlerRegistration<{ warehouseId?: string }, ReplenishmentRowDto[]> = {
    query: ListReplenishment,
    access: { permission: 'stock.reorder-rule.read' },
    validate(input) {
      const r = new InputReader(input ?? {})
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return warehouseId ? { warehouseId } : {}
    },
    handle: (input, ctx) => rowsOf(deps, ctx, input.warehouseId),
  }
  return [list]
}

const DAY = 86_400_000

export function replenishmentCommandHandlers(deps: StockDeps) {
  const run: CommandHandlerRegistration<{ readonly ruleIds?: readonly string[] }, { readonly suggested: number }> = {
    command: RunReplenishment,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input ?? {})
      const given = (input as { ruleIds?: unknown } | undefined)?.ruleIds !== undefined
      const ruleIds = r.list('ruleIds', { pattern: ID, max: 1000 })
      r.done()
      return given ? { ruleIds } : {}
    },
    async handle(input, ctx) {
      const lead = new Map((await deps.t.reorderRules.find()).map((x) => [x.id, x.lead_days]))
      let suggested = 0
      for (const row of await rowsOf(deps, ctx)) {
        if (parse(row.suggested, QTY) === 0n || (input.ruleIds && !input.ruleIds.includes(row.ruleId))) continue
        const days = lead.get(row.ruleId)
        ctx.publish(ReorderSuggestedV1, {
          variantId: row.variantId,
          warehouseId: row.warehouseId,
          qty: row.suggested,
          route: row.route,
          ruleId: row.ruleId,
          ...(days ? { neededBy: new Date(ctx.now().getTime() + days * DAY).toISOString().slice(0, 10) } : {}),
        })
        suggested++
      }
      return { suggested }
    },
  }
  return [run]
}
