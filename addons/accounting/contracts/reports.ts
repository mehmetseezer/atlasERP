/**
 * Defterler ve mizan (Modül Kitapçığı accounting, "Raporlar"). Yalnızca kesinleşmiş fişler; ters kaydedilen fiş
 * de defterde kalır, ters fişiyle netleşir. Tutarlar TRY; bakiye borç eksi alacaktır (alacak bakiyesi eksi).
 * Aralık tek mali yıl içindedir: devir, yılın başından aralığın başına kadarki kayıtlardır. İki uç da
 * verilmezse içinde bulunulan ay. İzin: accounting.report.read
 */
import { defineQuery } from '@atlas/sdk'
import type { DocumentTypeDto, EntryTypeDto } from './entries.ts'

export interface ReportRangeInput {
  readonly from?: string
  readonly to?: string
}
export interface ReportRangeDto {
  readonly from: string
  readonly to: string
  /** Önceki mali yılda kayıt var ama bu yılın açılış fişi yok: devir önceki yılın bakiyelerini içermez */
  readonly openingMissing: boolean
}

export interface AccountBalanceDto {
  readonly accountCode: string
  readonly accountName: string
  readonly from: string
  readonly to: string
  readonly opening: string
  readonly debit: string
  readonly credit: string
  readonly balance: string
}
/** Alt hesaplar dahil; `partnerId` verilirse yalnızca o carinin satırları. */
export const GetAccountBalance = defineQuery<
  { readonly accountCode: string; readonly from: string; readonly to: string; readonly partnerId?: string },
  AccountBalanceDto
>('accounting.get-account-balance.v1')

export interface JournalBookLineDto {
  readonly accountCode: string
  readonly accountName: string
  readonly partnerName: string
  readonly costCenterCode: string
  readonly description: string
  readonly documentType: DocumentTypeDto | ''
  readonly documentNo: string
  readonly documentDate: string
  readonly debit: string
  readonly credit: string
}
export interface JournalBookEntryDto {
  readonly id: string
  readonly number: string
  /** Yıl içinde boşluksuz madde numarası */
  readonly journalNo: number
  /** Dönem kilitlenip numara kesinleşti mi; değilse araya giren fişle değişebilir */
  readonly isFinal: boolean
  readonly date: string
  readonly type: EntryTypeDto
  readonly description: string
  readonly debit: string
  readonly credit: string
  readonly lines: readonly JournalBookLineDto[]
}
export interface JournalBookDto extends ReportRangeDto {
  readonly entries: readonly JournalBookEntryDto[]
  readonly totalDebit: string
  readonly totalCredit: string
}
/** Yevmiye defteri, madde sırasıyla */
export const GetJournalBook = defineQuery<ReportRangeInput, JournalBookDto>('accounting.get-journal-book.v1')

export interface LedgerLineDto {
  readonly entryId: string
  readonly entryNo: string
  readonly date: string
  readonly accountCode: string
  readonly description: string
  readonly lineDescription: string
  readonly partnerName: string
  readonly costCenterCode: string
  readonly documentNo: string
  readonly debit: string
  readonly credit: string
  /** Yürüyen bakiye */
  readonly balance: string
}
export interface LedgerSectionDto {
  readonly accountCode: string
  readonly accountName: string
  readonly opening: string
  readonly debit: string
  readonly credit: string
  readonly balance: string
  readonly lines: readonly LedgerLineDto[]
}
export interface GeneralLedgerDto extends ReportRangeDto {
  readonly sections: readonly LedgerSectionDto[]
}
/** Büyük defter: ana hesap başına bir bölüm. `accountCode` sınıf, grup ya da ana hesapla daraltır. */
export const GetGeneralLedger = defineQuery<ReportRangeInput & { readonly accountCode?: string }, GeneralLedgerDto>(
  'accounting.get-general-ledger.v1'
)

export interface AccountStatementDto extends ReportRangeDto, LedgerSectionDto {}
/** Hesap ekstresi: hesap ve alt hesapları; cari ve masraf merkeziyle (alt merkezler dahil) daraltılır. */
export const GetAccountStatement = defineQuery<
  ReportRangeInput & { readonly accountCode: string; readonly partnerId?: string; readonly costCenterId?: string },
  AccountStatementDto
>('accounting.get-account-statement.v1')

export type TrialBalanceLevelDto = 'main' | 'sub' | 'partner'
export interface TrialBalanceAmountsDto {
  readonly debit: string
  readonly credit: string
  /** Yıl başından aralığın sonuna (kümülatif) */
  readonly totalDebit: string
  readonly totalCredit: string
  readonly balanceDebit: string
  readonly balanceCredit: string
}
export interface TrialBalanceRowDto extends TrialBalanceAmountsDto {
  readonly kind: 'account' | 'partner'
  /** Cari satırında cari kodu */
  readonly code: string
  readonly name: string
  /** 3: ana hesap, 4 ve üstü: alt hesap; cari satırında hesabının bir altı */
  readonly level: number
  readonly accountCode: string
  readonly partnerId: string | null
}
export interface TrialBalanceDto extends ReportRangeDto {
  readonly level: TrialBalanceLevelDto
  readonly rows: readonly TrialBalanceRowDto[]
  /** Ana hesap satırlarının toplamı */
  readonly totals: TrialBalanceAmountsDto
  /** Kabul 8: üç sütun çiftinde de borç = alacak */
  readonly isBalanced: boolean
}
/** Mizan. `main` ana hesap, `sub` alt hesaplar da, `partner` cari kırılımı da. Varsayılan `main` */
export const GetTrialBalance = defineQuery<
  ReportRangeInput & { readonly level?: TrialBalanceLevelDto },
  TrialBalanceDto
>('accounting.get-trial-balance.v1')

type Named = { readonly id: string; readonly code: string; readonly name: string }
/** Rapor ekranlarının süzgeç listeleri */
export const GetReportLookups = defineQuery<
  Record<string, never>,
  {
    readonly accounts: ReadonlyArray<{ readonly code: string; readonly name: string }>
    readonly partners: readonly Named[]
    readonly costCenters: readonly Named[]
  }
>('accounting.get-report-lookups.v1')
