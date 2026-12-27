/**
 * Kontrol listeleri: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/checklist.ts içindedir.
 */
import { __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type ChecklistLineKind, type ChecklistLineDto, type ChecklistLineInput } from '../contracts/index.ts'

export type ChecklistLineRow = {
  id: string
  company_id: string
  checklist_id: string
  sequence: number
  question: string
  kind: string
  mandatory: number
  unit: string
  min_value: string | null
  max_value: string | null
}

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

function toChecklistLine(r: ChecklistLineRow): ChecklistLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    question: r.question,
    kind: r.kind as ChecklistLineKind,
    mandatory: r.mandatory === 1,
    unit: r.unit,
    minValue: r.min_value,
    maxValue: r.max_value,
  }
  return line
}

export const findChecklistLines = async (table: ScopedTable<ChecklistLineRow>, checklistId: string): Promise<ChecklistLineDto[]> =>
  (await table.find({ checklist_id: checklistId }, { orderBy: [['sequence', 'asc']] })).map(toChecklistLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readChecklistLines(input: unknown, r: InputReader): ChecklistLineInput[] {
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
    const value = readChecklistLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readChecklistLine(r: InputReader): ChecklistLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const question = r.text('question', { required: true, max: 200 }) ?? ''
  const kind = r.text('kind', { required: true, pattern: /^(yes_no|measure|note)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const mandatory = r.bool('mandatory') ?? true
  const unit = r.text('unit', { max: 200 }) ?? ''
  const minValue = r.text('minValue', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const maxValue = r.text('maxValue', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  return {
    ...(id ? { id } : {}),
    question,
    kind: kind as ChecklistLineKind,
    mandatory,
    unit,
    ...(minValue !== undefined ? { minValue } : {}),
    ...(maxValue !== undefined ? { maxValue } : {}),
  }
}

const columnsOf = (input: ChecklistLineInput) => ({
  question: input.question,
  kind: input.kind,
  mandatory: input.mandatory ? 1 : 0,
  unit: input.unit ?? '',
  min_value: input.minValue ?? null,
  max_value: input.maxValue ?? null,
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveChecklistLines(
  table: ScopedTable<ChecklistLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  checklistId: string,
  input: readonly ChecklistLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ checklist_id: checklistId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, checklist_id: checklistId, ...values })
  }
  for (const id of old) await table.delete({ id })
}
