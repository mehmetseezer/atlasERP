/** Süreç yeterliliği: dönemde karara bağlanan muayenelerin sayısal ölçümlerinden hesaplanır (ADR-0041). */
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { RunCapability, type CapabilityInput, type CapabilityRow } from '../contracts/index.ts'
import { capability } from '../domain/capability.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import type { QualityDeps } from './deps.ts'
import type { CharacteristicRow } from './rows.ts'

/** Sapma ölçek 8'de hesaplanır, 6 ondalıkla verilir. */
const DEVIATION = 8

const dayAfter = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

export function capabilityHandler(deps: QualityDeps): QueryHandlerRegistration<CapabilityInput, CapabilityRow[]> {
  const { t } = deps
  return {
    query: RunCapability,
    access: { permission: 'quality.inspection.report' },
    validate(input) {
      const r = new InputReader(input)
      const [from, to] = (['from', 'to'] as const).map((name) => r.text(name, { required: true, pattern: /^\d{4}-\d{2}-\d{2}$/ }) ?? '')
      const variantId = r.text('variantId', { pattern: ID })
      r.done()
      return { from: from!, to: to!, ...(variantId ? { variantId } : {}) }
    },
    async handle({ from, to, variantId }) {
      const inspections = await t.inspections.select({
        where: { decided_on: { from, before: dayAfter(to) }, ...(variantId ? { variant_id: variantId } : {}) },
        orderBy: [['decided_on', 'asc'], ['number', 'asc']],
      })
      if (!inspections.length) return []
      const where = { inspection_id: { in: inspections.map((i) => i.id) } }
      const [characteristics, results] = await Promise.all([t.characteristics.select({ where: { ...where, kind: 'measure' } }), t.results.select({ where, orderBy: [['sample_no', 'asc']] })])
      const measured = new Map<string, bigint[]>()
      for (const r of results) measured.set(r.characteristic_id, [...(measured.get(r.characteristic_id) ?? []), ...(/^-?\d/.test(r.value) ? [parse(r.value, QTY)] : [])])

      const ofInspection = new Map<string, CharacteristicRow[]>()
      for (const c of characteristics) ofInspection.set(c.inspection_id, [...(ofInspection.get(c.inspection_id) ?? []), c])
      const series = new Map<string, { variantId: string; last: CharacteristicRow; groups: bigint[][] }>()
      for (const i of inspections)
        for (const c of ofInspection.get(i.id) ?? []) {
          const values = measured.get(c.id) ?? []
          if (!values.length) continue
          const key = JSON.stringify([i.variant_id, c.name, c.unit])
          const found = series.get(key)
          // Plan değiştiyse güncel limitler geçerlidir.
          series.set(key, { variantId: i.variant_id, last: c, groups: [...(found?.groups ?? []), values] })
        }

      return [...series.values()]
        .map(({ variantId: variant, last, groups }) => {
          const limit = (v: string | null) => (v === null || v === '' ? null : parse(v, QTY))
          const [lower, upper] = [limit(last.lower_limit), limit(last.upper_limit)]
          const c = capability(groups, { lower, upper })
          const text = (v: bigint | null) => (v === null ? null : format(v, 2, true))
          const row: CapabilityRow = {
            variantId: variant,
            characteristic: last.name,
            unit: last.unit,
            lowerLimit: lower === null ? null : format(lower, QTY),
            upperLimit: upper === null ? null : format(upper, QTY),
            inspections: groups.length,
            count: c.count,
            mean: format(c.mean, QTY),
            min: format(c.min, QTY),
            max: format(c.max, QTY),
            deviation: c.deviation === null ? null : format(c.deviation / 100n, DEVIATION - 2),
            cp: text(c.cp),
            cpk: text(c.cpk),
            ppk: text(c.ppk),
            outside: c.outside,
          }
          return { row, rank: c.cpk }
        })
        .sort((a, b) => (a.rank === null ? (b.rank === null ? 0 : 1) : b.rank === null ? -1 : a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
        .map((x) => x.row)
    },
  }
}
