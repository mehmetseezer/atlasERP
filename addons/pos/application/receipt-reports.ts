/**
 * Fişler: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportReceipts,
  type ReceiptDto,
} from '../contracts/index.ts'
import { toReceipt, visibleReceipt, type ReceiptTeams, type ReceiptRow } from './receipt.ts'

const EXPORT = { permission: 'pos.receipt.export' } as const

export function receiptReportQueryHandlers(table: ScopedTable<ReceiptRow>, teams: ReceiptTeams) {
  const all: QueryHandlerRegistration<Record<string, never>, ReceiptDto[]> = {
    query: ExportReceipts,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleReceipt(ctx, teams))).map(toReceipt)
    },
  }
  return [all]
}
