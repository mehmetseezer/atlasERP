/**
 * Ürün reçeteleri: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/bom.ts içindedir.
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type BomLineDto, type BomLineInput } from '../contracts/index.ts'
import type { BomLineRow } from './rows.ts'

export type { BomLineRow }

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

function toBomLine(r: BomLineRow): BomLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    variantId: r.variant_id,
    qty: r.qty,
    uomCode: r.uom_code,
    scrapPercent: r.scrap_percent,
    operationNo: r.operation_no,
  }
  return line
}

export const findBomLines = async (table: ScopedTable<BomLineRow>, bomId: string): Promise<BomLineDto[]> =>
  (await table.find({ bom_id: bomId }, { orderBy: [['sequence', 'asc']] })).map(toBomLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readBomLines(input: unknown, r: InputReader): BomLineInput[] {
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
    const value = readBomLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readBomLine(r: InputReader): BomLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const variantId = r.text('variantId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const qty = r.text('qty', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const uomCode = r.text('uomCode', { max: 200 }) ?? ''
  const scrapPercent = r.text('scrapPercent', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  if (Number(qty) <= 0) r.issues.push({ path: 'qty', message: __('sıfırdan büyük olmalı') })
  if (Number(scrapPercent) < 0) r.issues.push({ path: 'scrapPercent', message: __('eksi olamaz') })
  const operationNo = r.int('operationNo', { min: 0 }) || undefined
  return {
    ...(id ? { id } : {}),
    variantId: variantId as string,
    qty: qty as string,
    uomCode,
    scrapPercent: scrapPercent as string,
    ...(operationNo !== undefined ? { operationNo } : {}),
  }
}

const columnsOf = (input: BomLineInput) => ({
  variant_id: input.variantId,
  qty: input.qty,
  uom_code: input.uomCode ?? '',
  scrap_percent: input.scrapPercent,
  operation_no: input.operationNo ?? null,
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveBomLines(
  table: ScopedTable<BomLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  bomId: string,
  input: readonly BomLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ bom_id: bomId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, bom_id: bomId, ...values })
  }
  for (const id of old) await table.delete({ id })
}

/** Satırdaki bağlı kaydı kimliğiyle bulur (infrastructure/adapters/bom-line-refs.ts). */
export interface BomLineRefs {
  variantId(id: string): Promise<unknown>
}

/** Satırlardaki bağlantılar var olan kayıtları göstermeli; kayıtlı satırda yalnızca değişen bağlantı denetlenir. */
export async function assertBomLineRefs(
  refs: BomLineRefs,
  input: readonly BomLineInput[],
  before: readonly BomLineRow[] = []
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
