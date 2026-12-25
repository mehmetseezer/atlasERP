/**
 * AQL tabloları: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/aql-table.ts içindedir.
 */
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type AqlTableLineDto, type AqlTableLineInput } from '../contracts/index.ts'

export type AqlTableLineRow = {
  id: string
  company_id: string
  aql_table_id: string
  sequence: number
  lot_from: number
  lot_to: number | null
  sample_size: number
  accept_number: number
}

const MAX_LINES = 500

function toAqlTableLine(r: AqlTableLineRow): AqlTableLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    lotFrom: r.lot_from,
    lotTo: r.lot_to,
    sampleSize: r.sample_size,
    acceptNumber: r.accept_number,
  }
  return line
}

export const findAqlTableLines = async (table: ScopedTable<AqlTableLineRow>, aqlTableId: string): Promise<AqlTableLineDto[]> =>
  (await table.find({ aql_table_id: aqlTableId }, { orderBy: [['sequence', 'asc']] })).map(toAqlTableLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readAqlTableLines(input: unknown, r: InputReader): AqlTableLineInput[] {
  const raw = (input as { lines?: unknown } | null | undefined)?.lines
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: 'satır listesi olmalı' })
    return []
  }
  if (raw.length > MAX_LINES) {
    r.issues.push({ path: 'lines', message: `en çok ${MAX_LINES} satır olabilir` })
    return []
  }
  return raw.map((item: unknown, i) => {
    const line = new InputReader(item)
    const value = readAqlTableLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readAqlTableLine(r: InputReader): AqlTableLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const lotFrom = r.int('lotFrom', { required: true, min: 1 })
  const lotTo = r.int('lotTo', { min: 1 })
  const sampleSize = r.int('sampleSize', { required: true, min: 1, max: 2000 })
  const acceptNumber = r.int('acceptNumber', { required: true, min: 0, max: 2000 })
  return {
    ...(id ? { id } : {}),
    lotFrom: lotFrom as number,
    ...(lotTo !== undefined ? { lotTo } : {}),
    sampleSize: sampleSize as number,
    acceptNumber: acceptNumber as number,
  }
}

const columnsOf = (input: AqlTableLineInput) => ({
  lot_from: input.lotFrom,
  lot_to: input.lotTo ?? null,
  sample_size: input.sampleSize,
  accept_number: input.acceptNumber,
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveAqlTableLines(
  table: ScopedTable<AqlTableLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  aqlTableId: string,
  input: readonly AqlTableLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ aql_table_id: aqlTableId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, aql_table_id: aqlTableId, ...values })
  }
  for (const id of old) await table.delete({ id })
}
