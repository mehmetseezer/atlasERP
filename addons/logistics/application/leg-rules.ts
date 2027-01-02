/** Ayaklı işin ve ayağın kısıtları; tamamlanan durağın korunması. */
import { ConflictError, __ } from '@atlas/kernel'
import type { OrderInput, OrderStopDto } from '../contracts/index.ts'
import type { OrderRow } from './order.ts'
import { invalid } from './rules.ts'

export const stopsOf = (row: Pick<OrderRow, 'stops'>) => JSON.parse(row.stops) as OrderStopDto[]

/** Araç, yola çıkış ve teslim yalnızca tek parça işte ya da ayakta yürür. */
export function assertLeaf(row: OrderRow): void {
  if (row.has_legs) throw new ConflictError(__('{number} ayaklara bölünmüş; bu işlem ayağın kendisinde yapılır.', { number: row.number }))
}

/** Fatura ve iptal ana işte yapılır. */
export function assertWholeJob(row: OrderRow): void {
  if (row.parent_id) throw new ConflictError(__('{number} bir işin ayağı; fatura ve iptal ana işten yapılır.', { number: row.number }))
}

/** Ana işin yükü ve güzergâhı ayaklarındadır; müşteri ve satış da yalnızca ana işten değişir. */
export function assertLegFields(before: OrderRow, input: OrderInput): void {
  const same = (a: string | null, b: string | undefined) => (a ?? '') === (b ?? '')
  const amount = (v: string | null | undefined) => (v ? Number(v) : null)
  if (before.parent_id) {
    if (before.customer_id !== input.customerId) throw invalid('customerId', __('ana işten değişir'))
    if (amount(before.sale_amount) !== amount(input.saleAmount)) throw invalid('saleAmount', __('ana işten değişir'))
  }
  if (!before.has_legs) return
  const places = (stops: ReadonlyArray<{ kind: string; place: string }>) => stops.map((s) => `${s.kind}:${s.place}`).join('|')
  const moved =
    before.customer_id !== input.customerId ||
    before.load_place !== input.loadPlace ||
    before.unload_place !== input.unloadPlace ||
    before.load_on !== input.loadOn ||
    !same(before.unload_on, input.unloadOn) ||
    amount(before.weight_kg) !== amount(input.weightKg) ||
    before.pallets !== (input.pallets ?? null) ||
    !same(before.depot, input.depot) ||
    places(stopsOf(before)) !== places(input.stops ?? [])
  if (moved) throw new ConflictError(__('İş ayaklara bölünmüş; müşteri, güzergâh, gün ve yük ayaklardan değişir.'))
}

/** Formdan gelen duraklara, tamamlanmış durakların sonucunu geri koyar; tamamlanan durak silinmez ve yeri değişmez. */
export function keepDoneStops(before: OrderRow, input: OrderInput): string {
  const done = stopsOf(before).filter((s) => s.result)
  const stops = (input.stops ?? []).map((s) => {
    const i = done.findIndex((d) => d.kind === s.kind && d.place === s.place)
    return i < 0 ? s : { ...done.splice(i, 1)[0]!, address: s.address ?? '', contact: s.contact ?? '' }
  })
  if (done.length) throw new ConflictError(__('{place} durağı tamamlanmış; silinemez ve yeri değişmez.', { place: done[0]!.place }))
  return JSON.stringify(stops)
}
