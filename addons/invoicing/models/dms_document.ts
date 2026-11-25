import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Invoice from './invoice.ts'

export interface ExtractedInvoiceLine {
  productName: string
  qty: number
  unitPrice: number
  taxRate: number
  subtotal: number
}

export default class DmsDocument extends BaseModel {
  public static table = 'dms_documents'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'file_path' })
  declare filePath: string | null

  @column({ columnName: 'file_type' })
  declare fileType: string

  @column({ columnName: 'file_size' })
  declare fileSize: number

  @column()
  declare category: string // 'finance', 'purchase', 'hr', 'general'

  @column({ columnName: 'extracted_ref' })
  declare extractedRef: string | null

  @column({ columnName: 'extracted_date' })
  declare extractedDate: string | null

  @column({ columnName: 'extracted_supplier_name' })
  declare extractedSupplierName: string | null

  @column({ columnName: 'extracted_tax_id' })
  declare extractedTaxId: string | null

  @column({ columnName: 'extracted_untaxed_amount' })
  declare extractedUntaxedAmount: number

  @column({ columnName: 'extracted_tax_amount' })
  declare extractedTaxAmount: number

  @column({ columnName: 'extracted_total_amount' })
  declare extractedTotalAmount: number

  @column({
    columnName: 'extracted_lines',
    prepare: (value: ExtractedInvoiceLine[] | null | unknown) =>
      value ? JSON.stringify(value) : null,
    consume: (value: string | ExtractedInvoiceLine[] | null | unknown): ExtractedInvoiceLine[] => {
      if (!value) return []
      if (typeof value === 'string') {
        try {
          return JSON.parse(value) as ExtractedInvoiceLine[]
        } catch {
          return []
        }
      }
      return Array.isArray(value) ? (value as ExtractedInvoiceLine[]) : []
    },
  })
  declare extractedLines: ExtractedInvoiceLine[] | null

  @column({ columnName: 'raw_text' })
  declare rawText: string | null

  @column()
  declare status: 'draft' | 'extracted' | 'converted_to_bill'

  @column({ columnName: 'converted_invoice_id' })
  declare convertedInvoiceId: number | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Invoice, { foreignKey: 'convertedInvoiceId' })
  declare invoice: BelongsTo<typeof Invoice>
}
