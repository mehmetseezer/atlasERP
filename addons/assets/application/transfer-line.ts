/**
 * Kıymet transferleri: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/transfer.ts içindedir.
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type TransferLineDto, type TransferLineInput } from '../contracts/index.ts'

export type TransferLineRow = {
  id: string
  company_id: string
  transfer_id: string
  sequence: number
  asset_id: string
  note: string
}

const MAX_LINES = 500

function toTransferLine(r: TransferLineRow): TransferLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    assetId: r.asset_id,
    note: r.note,
  }
  return line
}

export const findTransferLines = async (table: ScopedTable<TransferLineRow>, transferId: string): Promise<TransferLineDto[]> =>
  (await table.find({ transfer_id: transferId }, { orderBy: [['sequence', 'asc']] })).map(toTransferLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readTransferLines(input: unknown, r: InputReader): TransferLineInput[] {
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
    const value = readTransferLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readTransferLine(r: InputReader): TransferLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const assetId = r.text('assetId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const note = r.text('note', { max: 200 }) ?? ''
  return {
    ...(id ? { id } : {}),
    assetId: assetId as string,
    note,
  }
}

const columnsOf = (input: TransferLineInput) => ({
  asset_id: input.assetId,
  note: input.note ?? '',
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveTransferLines(
  table: ScopedTable<TransferLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  transferId: string,
  input: readonly TransferLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ transfer_id: transferId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, transfer_id: transferId, ...values })
  }
  for (const id of old) await table.delete({ id })
}

/** Satırdaki bağlı kaydı kimliğiyle bulur (infrastructure/adapters/transfer-line-refs.ts). */
export interface TransferLineRefs {
  assetId(id: string): Promise<unknown>
}

/** Satırlardaki bağlantılar var olan kayıtları göstermeli; kayıtlı satırda yalnızca değişen bağlantı denetlenir. */
export async function assertTransferLineRefs(
  refs: TransferLineRefs,
  input: readonly TransferLineInput[],
  before: readonly TransferLineRow[] = []
): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  const known = new Map<string, boolean>()
  for (const [i, line] of input.entries()) {
    const old = line.id ? before.find((r) => r.id === line.id) : undefined
    const links = [
      { field: 'assetId', value: line.assetId, old: old?.asset_id, find: refs.assetId },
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
