/**
 * İrsaliye / transfer çıktısı (Modül Kitapçığı 03 "Yazdırma"): yazdırma bir olaydır ve etkinlik
 * akışına "Yazdırıldı" düşer; antet şirket kartından gelir.
 */
import { defineCommand } from '@atlas/sdk'

/** Yazdırma şablonunun antetindeki şirket bilgileri (şirket kartından). */
export interface StockLetterheadDto {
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

/** İzin: stock.transfer.read. Transfer belgesi yazdırıldı: etkinlik akışına not düşer, antet döner. */
export const RecordTransferPrint = defineCommand<{ readonly id: string }, StockLetterheadDto>('stock.record-transfer-print.v1')
