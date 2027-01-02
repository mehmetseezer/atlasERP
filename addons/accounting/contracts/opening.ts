/** Açılış bakiyelerinin eski programın mizanından aktarılması (ADR-0082). İzin: accounting.entry.create */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { JournalEntryDetailDto } from './entries.ts'

export interface OpeningInput {
  readonly date: string
  /** Excel'den yapıştırılan tablo ya da CSV dosyasının içeriği; ilk satırı başlıktır */
  readonly content: string
}
export interface OpeningPreviewDto {
  readonly rows: ReadonlyArray<{
    readonly line: number
    readonly code: string
    readonly name: string
    readonly debit: string
    readonly credit: string
    /** Yazılacağı hesap; bulunamadıysa boş */
    readonly accountCode: string
    readonly accountName: string
    readonly partnerName: string
    readonly problem: string
  }>
  readonly totalDebit: string
  readonly totalCredit: string
  readonly isBalanced: boolean
  /** Tablonun bütününü ilgilendiren sorun; varsa aktarılamaz */
  readonly problem: string
  readonly problemCount: number
}
export const PreviewOpeningBalances = defineQuery<OpeningInput, OpeningPreviewDto>('accounting.preview-opening-balances.v1')
/** Sorunu olan satır varken aktarılmaz. Taslak açılış fişi oluşur; kesinleştirmeden önce değiştirilebilir. */
export const ImportOpeningBalances = defineCommand<OpeningInput, JournalEntryDetailDto>('accounting.import-opening-balances.v1')
