/**
 * Kontrol planları: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/plan.ts içindedir.
 */
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type PlanLineKind, type PlanLineDto, type PlanLineInput } from '../contracts/index.ts'

export type PlanLineRow = {
  id: string
  company_id: string
  plan_id: string
  sequence: number
  name: string
  kind: string
  unit: string
  nominal: string | null
  lower_limit: string | null
  upper_limit: string | null
  choices: string
  accepted: string
  critical: number
}

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

function toPlanLine(r: PlanLineRow): PlanLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    name: r.name,
    kind: r.kind as PlanLineKind,
    unit: r.unit,
    nominal: r.nominal,
    lowerLimit: r.lower_limit,
    upperLimit: r.upper_limit,
    choices: r.choices,
    accepted: r.accepted,
    critical: r.critical === 1,
  }
  return line
}

export const findPlanLines = async (table: ScopedTable<PlanLineRow>, planId: string): Promise<PlanLineDto[]> =>
  (await table.find({ plan_id: planId }, { orderBy: [['sequence', 'asc']] })).map(toPlanLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readPlanLines(input: unknown, r: InputReader): PlanLineInput[] {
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
    const value = readPlanLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readPlanLine(r: InputReader): PlanLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const kind = r.text('kind', { required: true, pattern: /^(measure|pass_fail|select)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const unit = r.text('unit', { max: 200 }) ?? ''
  const nominal = r.text('nominal', { max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  const lowerLimit = r.text('lowerLimit', { max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  const upperLimit = r.text('upperLimit', { max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  const choices = r.text('choices', { max: 200 }) ?? ''
  const accepted = r.text('accepted', { max: 200 }) ?? ''
  const critical = r.bool('critical') ?? false
  return {
    ...(id ? { id } : {}),
    name,
    kind: kind as PlanLineKind,
    unit,
    ...(nominal !== undefined ? { nominal } : {}),
    ...(lowerLimit !== undefined ? { lowerLimit } : {}),
    ...(upperLimit !== undefined ? { upperLimit } : {}),
    choices,
    accepted,
    critical,
  }
}

const columnsOf = (input: PlanLineInput) => ({
  name: input.name,
  kind: input.kind,
  unit: input.unit ?? '',
  nominal: input.nominal ?? null,
  lower_limit: input.lowerLimit ?? null,
  upper_limit: input.upperLimit ?? null,
  choices: input.choices ?? '',
  accepted: input.accepted ?? '',
  critical: input.critical ? 1 : 0,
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
