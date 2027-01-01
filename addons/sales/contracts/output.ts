/**
 * Belge çıktısı ve dışa aktarma (Modül Kitapçığı 03 "Yazdırma" ve "İçe ve dışa aktarma"):
 * yazdırma bir olaydır ve etkinlik akışına "Yazdırıldı" düşer; dışa aktarma `sales.order.export` ister.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Yazdırma şablonunun antetindeki şirket bilgileri (şirket kartından). */
export interface LetterheadDto {
  readonly legalName: string
  readonly tradeName: string
  readonly address: string
  readonly phone: string
  readonly email: string
  readonly taxOffice: string
  readonly taxNumber: string
  readonly mersisNo: string
  /** Logo yoksa boş */
  readonly logoUrl: string
}

/** İzin: sales.quotation.read. Teklif yazdırıldı: etkinlik akışına not düşer, antet döner. */
export const RecordQuotationPrint = defineCommand<{ readonly id: string }, LetterheadDto>('sales.record-quotation-print.v1')
/** İzin: sales.order.read. Sipariş yazdırıldı: etkinlik akışına not düşer, antet döner. */
export const RecordOrderPrint = defineCommand<{ readonly id: string }, LetterheadDto>('sales.record-order-print.v1')

export interface SalesOrderExportDto {
  readonly columns: ReadonlyArray<{ readonly key: string; readonly label: string }>
  readonly rows: ReadonlyArray<Readonly<Record<string, string>>>
}

/** İzin: sales.order.export. Sipariş listesi (listedeki filtreyle ve kayıt kuralıyla aynı veri). */
export const ExportSalesOrders = defineQuery<{ readonly status?: string; readonly customerId?: string }, SalesOrderExportDto>(
  'sales.export-orders.v1'
)
