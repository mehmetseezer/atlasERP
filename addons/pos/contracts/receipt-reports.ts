/** Fişler: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ReceiptDto } from './receipt.ts'

/** İzin: pos.receipt.export. Bütün kayıtlar. */
export const ExportReceipts = defineQuery<Record<string, never>, ReceiptDto[]>('pos.export-receipts.v1')
