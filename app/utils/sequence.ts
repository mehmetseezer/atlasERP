import { type LucidModel } from '@adonisjs/lucid/types/model'
import { type TransactionClientContract, type QueryClientContract } from '@adonisjs/lucid/types/database'

export interface SequenceOptions {
  prefix: string
  year?: number | boolean
  padding?: number
  column?: string
  client?: TransactionClientContract | QueryClientContract
}

/**
 * 🔢 Kurumsal Referans / Seri No Üreteci (Odoo ir.sequence Standart Deseni)
 *
 * Örnek Kullanımlar:
 * - generateSequence(SalesOrder, { prefix: 'SO', year: true, padding: 4 }) -> "SO-2026-0001"
 * - generateSequence(PurchaseOrder, { prefix: 'PO', year: true, padding: 4 }) -> "PO-2026-0001"
 * - generateSequence(Invoice, { prefix: 'INV', year: true, padding: 4 }) -> "INV-2026-0001"
 * - generateSequence(Bom, { prefix: 'BOM', year: false, padding: 3, column: 'code' }) -> "BOM-001"
 * - generateSequence(Project, { prefix: 'PRJ', year: true, padding: 3, column: 'code' }) -> "PRJ-2026-001"
 */
export async function generateSequence(
  model: LucidModel,
  options: SequenceOptions
): Promise<string> {
  const {
    prefix,
    year = true,
    padding = 4,
    column = 'ref',
    client,
  } = options

  const currentYear = year === true ? new Date().getFullYear() : (typeof year === 'number' ? year : null)
  const patternPrefix = currentYear ? `${prefix}-${currentYear}-` : `${prefix}-`

  const query = client ? model.query({ client }) : model.query()
  const lastRecord = await query
    .whereILike(column, `${patternPrefix}%`)
    .orderBy('id', 'desc')
    .first()

  let nextNumber = 1
  if (lastRecord) {
    const rawVal = (lastRecord as unknown as Record<string, unknown>)[column]
    if (typeof rawVal === 'string') {
      const parts = rawVal.split('-')
      const lastSegment = parts[parts.length - 1]
      const parsed = Number.parseInt(lastSegment, 10)
      if (!Number.isNaN(parsed)) {
        nextNumber = parsed + 1
      }
    }
  }

  const paddedNum = String(nextNumber).padStart(padding, '0')
  return currentYear ? `${prefix}-${currentYear}-${paddedNum}` : `${prefix}-${paddedNum}`
}
