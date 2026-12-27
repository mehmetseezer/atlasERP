/**
 * Satış hedefleri: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/target.ts içindedir.
 */
import { __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type TargetLineDto, type TargetLineInput } from '../contracts/index.ts'

export type TargetLineRow = {
  id: string
  company_id: string
  target_id: string
  sequence: number
  month: number
  revenue: string
}

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

function toTargetLine(r: TargetLineRow): TargetLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    month: r.month,
    revenue: r.revenue,
  }
  return line
}

export const findTargetLines = async (table: ScopedTable<TargetLineRow>, targetId: string): Promise<TargetLineDto[]> =>
  (await table.find({ target_id: targetId }, { orderBy: [['sequence', 'asc']] })).map(toTargetLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readTargetLines(input: unknown, r: InputReader): TargetLineInput[] {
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
    const value = readTargetLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readTargetLine(r: InputReader): TargetLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const month = r.int('month', { required: true, min: 1, max: 12 })
  const revenue = r.text('revenue', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('revenue', revenue, { min: '0' })
  return {
    ...(id ? { id } : {}),
    month: month as number,
    revenue: revenue as string,
  }
}

const columnsOf = (input: TargetLineInput) => ({
  month: input.month,
  revenue: input.revenue,
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveTargetLines(
  table: ScopedTable<TargetLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  targetId: string,
  input: readonly TargetLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ target_id: targetId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, target_id: targetId, ...values })
  }
  for (const id of old) await table.delete({ id })
}
