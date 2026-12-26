/** Dinlenen bütün kaynak olaylar ve çözücüleri. */
import type { ReadSourceEvent } from '../../application/ports/source-documents.ts'
import { ASSET_READERS } from './assets.ts'
import { FINANCE_READERS } from './finance.ts'
import { EXPENSE_READERS } from './hr.ts'
import { PAYROLL_READERS } from './payroll.ts'
import type { SourceEventReader } from './reader.ts'
import { STOCK_READERS } from './stock.ts'

const READERS: readonly SourceEventReader[] = [...FINANCE_READERS, ...PAYROLL_READERS, ...STOCK_READERS, ...ASSET_READERS, ...EXPENSE_READERS]

export const SOURCE_EVENTS = READERS.map(([event]) => event)

export const readSourceEvent: ReadSourceEvent = (eventType, payload) => {
  const reader = READERS.find(([event]) => event.name === eventType)?.[1]
  if (!reader) throw new Error(`dinlenmeyen olay: ${eventType}`)
  return reader(payload)
}
