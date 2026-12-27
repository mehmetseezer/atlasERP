/**
 * Fırsatlar: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/opportunity.ts içindedir.
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type OpportunityLineDto, type OpportunityLineInput } from '../contracts/index.ts'
import { opportunityLineAmount, opportunityTotals } from '../domain/opportunity.ts'

export type OpportunityLineRow = {
  id: string
  company_id: string
  opportunity_id: string
  sequence: number
  variant_id: string
  qty: string
  unit_price: string
  amount: string | null
}

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

function toOpportunityLine(r: OpportunityLineRow): OpportunityLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    variantId: r.variant_id,
    qty: r.qty,
    unitPrice: r.unit_price,
  }
  return { ...line, amount: r.amount ?? opportunityLineAmount(line) }
}

export const findOpportunityLines = async (table: ScopedTable<OpportunityLineRow>, opportunityId: string): Promise<OpportunityLineDto[]> =>
  (await table.find({ opportunity_id: opportunityId }, { orderBy: [['sequence', 'asc']] })).map(toOpportunityLine)

/** Sonradan eklenen toplam, eski belgelerde boştur; satırlardan hesaplanır. */
export async function withOpportunityTotals<R extends { id: string; amount_total: string | null }>(
  table: ScopedTable<OpportunityLineRow>,
  rows: R[]
): Promise<R[]> {
  const empty = rows.filter((r) => r.amount_total === null)
  if (!empty.length) return rows
  const lines = await table.find(empty.length === 1 ? { opportunity_id: empty[0]!.id } : {})
  const byDocument = Map.groupBy(lines, (l) => l.opportunity_id)
  return rows.map((r) => {
    if (!empty.includes(r)) return r
    const totals = opportunityTotals((byDocument.get(r.id) ?? []).map(toOpportunityLine))
    return { ...r, amount_total: r.amount_total ?? totals.amountTotal }
  })
}

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readOpportunityLines(input: unknown, r: InputReader): OpportunityLineInput[] {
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
    const value = readOpportunityLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readOpportunityLine(r: InputReader): OpportunityLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const variantId = r.text('variantId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const qty = r.text('qty', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const unitPrice = r.text('unitPrice', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  return {
    ...(id ? { id } : {}),
    variantId: variantId as string,
    qty: qty as string,
    unitPrice: unitPrice as string,
  }
}

const columnsOf = (input: OpportunityLineInput) => ({
  variant_id: input.variantId,
  qty: input.qty,
  unit_price: input.unitPrice,
  amount: opportunityLineAmount(input),
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveOpportunityLines(
  table: ScopedTable<OpportunityLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  opportunityId: string,
  input: readonly OpportunityLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ opportunity_id: opportunityId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, opportunity_id: opportunityId, ...values })
  }
  for (const id of old) await table.delete({ id })
}

/** Satırdaki bağlı kaydı kimliğiyle bulur (infrastructure/adapters/opportunity-line-refs.ts). */
export interface OpportunityLineRefs {
  variantId(id: string): Promise<unknown>
}

/** Satırlardaki bağlantılar var olan kayıtları göstermeli; kayıtlı satırda yalnızca değişen bağlantı denetlenir. */
export async function assertOpportunityLineRefs(
  refs: OpportunityLineRefs,
  input: readonly OpportunityLineInput[],
  before: readonly OpportunityLineRow[] = []
): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  const known = new Map<string, boolean>()
  for (const [i, line] of input.entries()) {
    const old = line.id ? before.find((r) => r.id === line.id) : undefined
    const links = [
      { field: 'variantId', value: line.variantId, old: old?.variant_id, find: refs.variantId },
    ]
    for (const { field, value, old: saved, find } of links) {
      if (!value || value === saved) continue
      const key = `${field}:${value}`
      if (!known.has(key)) {
        const found = await find(value).catch((error: unknown) => {
          if (error instanceof NotFoundError) return undefined
          throw error
        })
        known.set(key, !!found)
      }
      if (!known.get(key)) issues.push({ path: `lines.${i}.${field}`, message: __('kayıt bulunamadı') })
    }
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}
