/**
 * Bakım planları: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/plan.ts içindedir.
 */
import { __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type PlanLineDto, type PlanLineInput } from '../contracts/index.ts'

export type PlanLineRow = {
  id: string
  company_id: string
  plan_id: string
  sequence: number
  variant_id: string
  part_name: string
  qty: string
}

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

function toPlanLine(r: PlanLineRow): PlanLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    variantId: r.variant_id,
    partName: r.part_name,
    qty: r.qty,
  }
  return line
}

export const findPlanLines = async (table: ScopedTable<PlanLineRow>, planId: string): Promise<PlanLineDto[]> =>
  (await table.find({ plan_id: planId }, { orderBy: [['sequence', 'asc']] })).map(toPlanLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readPlanLines(input: unknown, r: InputReader): PlanLineInput[] {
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
    const value = readPlanLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readPlanLine(r: InputReader): PlanLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const variantId = r.text('variantId', { max: 200 }) ?? ''
  const partName = r.text('partName', { max: 200 }) ?? ''
  const qty = r.text('qty', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('qty', qty, { min: '0.001' })
  return {
    ...(id ? { id } : {}),
    variantId,
    partName,
    qty: qty as string,
  }
}

const columnsOf = (input: PlanLineInput) => ({
  variant_id: input.variantId ?? '',
  part_name: input.partName ?? '',
  qty: input.qty,
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function savePlanLines(
  table: ScopedTable<PlanLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  planId: string,
  input: readonly PlanLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ plan_id: planId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, plan_id: planId, ...values })
  }
  for (const id of old) await table.delete({ id })
}
