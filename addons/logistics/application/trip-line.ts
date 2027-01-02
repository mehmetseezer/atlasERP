/**
 * Seferler: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/trip.ts içindedir.
 */
import { __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type TripLineKind, type TripLinePaidBy, type TripLineDto, type TripLineInput } from '../contracts/index.ts'
import { tripTotals } from '../domain/trip.ts'

export type TripLineRow = {
  id: string
  company_id: string
  trip_id: string
  sequence: number
  kind: string
  description: string
  amount: string
  paid_by: string
}

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

function toTripLine(r: TripLineRow): TripLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    kind: r.kind as TripLineKind,
    description: r.description,
    amount: r.amount,
    paidBy: r.paid_by as TripLinePaidBy,
  }
  return line
}

export const findTripLines = async (table: ScopedTable<TripLineRow>, tripId: string): Promise<TripLineDto[]> =>
  (await table.find({ trip_id: tripId }, { orderBy: [['sequence', 'asc']] })).map(toTripLine)

/** Sonradan eklenen toplam, eski belgelerde boştur; satırlardan hesaplanır. */
export async function withTripTotals<R extends { id: string; amount_total: string | null }>(
  table: ScopedTable<TripLineRow>,
  rows: R[]
): Promise<R[]> {
  const empty = rows.filter((r) => r.amount_total === null)
  if (!empty.length) return rows
  const lines = await table.find(empty.length === 1 ? { trip_id: empty[0]!.id } : {})
  const byDocument = Map.groupBy(lines, (l) => l.trip_id)
  return rows.map((r) => {
    if (!empty.includes(r)) return r
    const totals = tripTotals((byDocument.get(r.id) ?? []).map(toTripLine))
    return { ...r, amount_total: r.amount_total ?? totals.amountTotal }
  })
}

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readTripLines(input: unknown, r: InputReader): TripLineInput[] {
  const raw = (input as { lines?: unknown } | null | undefined)?.lines
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: __('satır listesi olmalı') })
    return []
  }
  if (raw.length > MAX_LINES) {
    r.issues.push({ path: 'lines', message: __('en çok {MAX_LINES} satır olabilir', { MAX_LINES }) })
    return []
  }
  return raw.map((item: unknown, i) => {
    const line = new InputReader(item)
    const value = readTripLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

/** Şoför avansı yalnızca kendi aracımızda, nakliyeci faturası yalnızca piyasadan araçta olur. */
export function assertPaidBy(r: InputReader, source: string, lines: readonly TripLineInput[]): void {
  for (const [i, l] of lines.entries()) {
    if (l.paidBy === 'driver' && source !== 'own') r.issues.push({ path: `lines.${i}.paidBy`, message: __('yalnızca kendi aracımızın şoföründe seçilir') })
    if (l.paidBy === 'carrier' && source !== 'carrier') r.issues.push({ path: `lines.${i}.paidBy`, message: __('yalnızca piyasadan araçta seçilir') })
  }
}

function readTripLine(r: InputReader): TripLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const kind = r.text('kind', { required: true, pattern: /^(fuel|toll|allowance|handling|waiting|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const description = r.text('description', { max: 200 }) ?? ''
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  const paidBy = (r.text('paidBy', { pattern: /^(company|driver|carrier)$/, patternMessage: __('listeden bir değer seçin') }) || 'company') as TripLinePaidBy
  return {
    ...(id ? { id } : {}),
    kind: kind as TripLineKind,
    description,
    amount: amount as string,
    paidBy,
  }
}

const columnsOf = (input: TripLineInput) => ({
  kind: input.kind,
  description: input.description ?? '',
  amount: input.amount,
  paid_by: input.paidBy ?? 'company',
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveTripLines(
  table: ScopedTable<TripLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  tripId: string,
  input: readonly TripLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ trip_id: tripId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, trip_id: tripId, ...values })
  }
  for (const id of old) await table.delete({ id })
}
