/** Vardiyanın sayılan fişleri ve ödemeleri. */
import type { CountedPayment } from '../domain/shift.ts'
import type { ReceiptRow } from './receipt.ts'
import type { PosTables } from './tables.ts'

const CHUNK = 500
/** Ciroya giren fişler: iadesi tamamlanan satış da o gün satılmıştır */
export const COUNTED = ['paid', 'returned']

export const countedReceipts = (t: PosTables, shiftId: string): Promise<ReceiptRow[]> =>
  t.receipts.select({ where: { shift_id: shiftId, status: { in: COUNTED } }, orderBy: [['created_at', 'asc']] })

export async function countedPayments(t: PosTables, receipts: readonly ReceiptRow[]): Promise<CountedPayment[]> {
  const kinds = new Map(receipts.map((r) => [r.id, r.kind as CountedPayment['kind']]))
  const ids = [...kinds.keys()]
  const out: CountedPayment[] = []
  for (let i = 0; i < ids.length; i += CHUNK)
    for (const p of await t.payments.select({ where: { receipt_id: { in: ids.slice(i, i + CHUNK) } } })) out.push({ kind: kinds.get(p.receipt_id)!, method: p.method, amount: p.amount })
  return out
}
