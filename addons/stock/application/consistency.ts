/**
 * İş kuralı 1: stok miktarı yalnızca hareketlerle değişir; quants türetilmiş tablodur ve
 * gerektiğinde hareketlerden yeniden hesaplanır. Bu komut farkları bulur ve isteğe bağlı düzeltir.
 */
import { InputReader, type CommandHandlerRegistration } from '@atlas/sdk'
import { CheckStockConsistency, type QuantCheckResult, type QuantDifferenceDto } from '../contracts/index.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import { SETTINGS, type StockDeps } from './deps.ts'
import { isStock } from './moves.ts'
import { locationMap } from './stock-queries.ts'

export function consistencyCommandHandlers(deps: StockDeps) {
  const check: CommandHandlerRegistration<{ repair?: boolean }, QuantCheckResult> = {
    command: CheckStockConsistency,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input ?? {})
      const repair = r.bool('repair')
      r.done()
      return repair ? { repair } : {}
    },
    async handle(input, ctx) {
      const all = await locationMap(deps)
      const key = (variantId: string, locationId: string, lotId: string | null, ownerId: string | null) => `${variantId}|${locationId}|${lotId ?? ''}|${ownerId ?? ''}`
      const expected = new Map<string, bigint>()
      for (const m of await deps.t.moves.find()) {
        const qty = parse(m.qty, QTY)
        const from = all.get(m.from_location_id)
        const to = all.get(m.to_location_id)
        if (from && isStock(from)) expected.set(key(m.variant_id, from.id, m.lot_id, m.owner_id), (expected.get(key(m.variant_id, from.id, m.lot_id, m.owner_id)) ?? 0n) - qty)
        if (to && isStock(to)) expected.set(key(m.variant_id, to.id, m.lot_id, m.owner_id), (expected.get(key(m.variant_id, to.id, m.lot_id, m.owner_id)) ?? 0n) + qty)
      }
      const quants = await deps.t.quants.find()
      const seen = new Set<string>()
      const wrong: Array<{ variantId: string; locationId: string; lotId: string | null; ownerId: string | null; quant?: (typeof quants)[number]; have: bigint; want: bigint }> = []
      for (const q of quants) {
        const k = key(q.variant_id, q.location_id, q.lot_id, q.owner_id)
        seen.add(k)
        const have = parse(q.qty, QTY)
        const want = expected.get(k) ?? 0n
        if (have !== want) wrong.push({ variantId: q.variant_id, locationId: q.location_id, lotId: q.lot_id, ownerId: q.owner_id, quant: q, have, want })
      }
      for (const [k, want] of expected) {
        if (seen.has(k) || want === 0n) continue
        const [variantId, locationId, lot, owner] = k.split('|') as [string, string, string, string]
        wrong.push({ variantId, locationId, lotId: lot || null, ownerId: owner || null, have: 0n, want })
      }
      let repaired = 0
      if (input.repair) {
        const now = ctx.now().toISOString()
        for (const w of wrong) {
          if (w.quant) await deps.t.quants.update({ id: w.quant.id }, { qty: format(w.want, QTY), updated_at: now })
          else
            await deps.t.quants.insert({
              id: ctx.newId(),
              company_id: ctx.companyId!,
              variant_id: w.variantId,
              location_id: w.locationId,
              lot_id: w.lotId,
              owner_id: w.ownerId,
              qty: format(w.want, QTY),
              reserved_qty: format(0n, QTY),
              updated_at: now,
            })
          repaired++
        }
        if (repaired) ctx.audit.resource('stock.quants', ctx.companyId!, { repaired: { before: 0, after: repaired } })
      }
      const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l.code]))
      const codes = new Map<string, string>()
      const differences: QuantDifferenceDto[] = []
      for (const w of wrong) {
        if (!codes.has(w.variantId)) codes.set(w.variantId, (await deps.catalog.product(w.variantId))?.code ?? '?')
        differences.push({
          variantId: w.variantId,
          variantCode: codes.get(w.variantId)!,
          locationPath: all.get(w.locationId)?.path ?? '',
          lotCode: w.lotId ? (lots.get(w.lotId) ?? null) : null,
          quantQty: format(w.have, QTY),
          movesQty: format(w.want, QTY),
        })
      }
      return { checked: new Set([...seen, ...expected.keys()]).size, differences, repaired }
    },
  }
  return [check]
}
