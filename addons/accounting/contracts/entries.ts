/** Yevmiye fişi sözleşmeleri. */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export type EntryTypeDto = 'general' | 'receipt' | 'payment' | 'opening' | 'closing' | 'adjustment'
export type EntryStatusDto = 'draft' | 'posted' | 'reversed'
export type DocumentTypeDto = 'invoice' | 'receipt' | 'check' | 'voucher' | 'shipment' | 'other'

export interface JournalLineInput {
  readonly accountCode: string
  /** Satırın para biriminde; borç ya da alacaktan tam olarak biri dolu */
  readonly debit?: string
  readonly credit?: string
  /** Varsayılan: hesabın para birimi, yoksa TRY */
  readonly currencyCode?: string
  /** Dövizli satırda; boşsa fiş tarihindeki kur */
  readonly rate?: string
  readonly partnerId?: string
  readonly costCenterId?: string
  readonly description?: string
  readonly documentType?: DocumentTypeDto
  readonly documentNo?: string
  readonly documentDate?: string
}

export interface JournalEntryInput {
  /** `closing` yalnızca yıl sonu kapanışından gelir */
  readonly type: Exclude<EntryTypeDto, 'closing'>
  readonly date?: string
  readonly description?: string
  readonly lines: readonly JournalLineInput[]
}

export interface JournalLineDto {
  readonly id: string
  readonly accountId: string
  readonly accountCode: string
  readonly accountName: string
  /** Yerel para (TRY) */
  readonly debit: string
  readonly credit: string
  readonly currencyCode: string
  readonly amountCurrency: string
  readonly rate: string
  readonly partnerId: string | null
  readonly partnerCode: string
  readonly partnerName: string
  readonly costCenterId: string | null
  readonly costCenterCode: string
  readonly description: string
  readonly documentType: DocumentTypeDto | ''
  readonly documentNo: string
  readonly documentDate: string
}

export interface JournalEntryDto {
  readonly id: string
  /** Taslakta boş */
  readonly number: string
  /** Yevmiye madde numarası; dönem kilitlenince verilir */
  readonly journalNo: number | null
  readonly date: string
  readonly type: EntryTypeDto
  readonly status: EntryStatusDto
  readonly description: string
  readonly totalDebit: string
  readonly totalCredit: string
  readonly isBalanced: boolean
  /** Elle girilen fişte null */
  readonly source: {
    readonly module: string
    readonly event: string
    readonly type: string
    readonly id: string
    readonly no: string
  } | null
  /** Bu fiş bir ters kayıtsa asıl fiş */
  readonly reversalOf: { readonly id: string; readonly number: string } | null
  readonly reversalReason: string
  /** Dolu: taslak onay bekliyor, değiştirilemez */
  readonly approvalRequestId: string | null
  readonly version: number
}

export interface JournalEntryDetailDto extends JournalEntryDto {
  /** Fiş ters kaydedildiyse ters fişi */
  readonly reversedBy: { readonly id: string; readonly number: string } | null
  readonly lines: readonly JournalLineDto[]
}

type Ref = { readonly id: string; readonly version: number }

/** Tarihe göre yeniden eskiye */
export const ListJournalEntries = defineQuery<
  { readonly status?: EntryStatusDto; readonly reversalsOnly?: boolean },
  JournalEntryDto[]
>('accounting.list-journal-entries.v1')
/** İzin: accounting.entry.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageJournalEntries = defineQuery<
  { readonly status?: EntryStatusDto; readonly reversalsOnly?: boolean; readonly grid: PageRequest },
  PageResult<JournalEntryDto>
>('accounting.page-journal-entries.v1')
export const GetJournalEntry = defineQuery<{ readonly id: string }, JournalEntryDetailDto>(
  'accounting.get-journal-entry.v1'
)
/** Kaynak belge: `finance` için `invoice` (alış ve iade faturaları dahil), `payment`, `cash_entry` */
export interface SourceRefDto {
  readonly module: string
  readonly type: string
  readonly id: string
}
/** Kaynak belgeden üretilen fişler, eskiden yeniye (iptalde ters fişi de) */
export const GetEntriesBySource = defineQuery<SourceRefDto, JournalEntryDetailDto[]>(
  'accounting.get-entries-by-source.v1'
)
/** Fiş ekranının seçim listeleri */
export const GetEntryLookups = defineQuery<
  Record<string, never>,
  {
    readonly accounts: ReadonlyArray<{ readonly code: string; readonly name: string }>
    readonly partners: ReadonlyArray<{ readonly id: string; readonly code: string; readonly name: string }>
    readonly costCenters: ReadonlyArray<{ readonly id: string; readonly code: string; readonly name: string }>
    readonly currencies: readonly string[]
  }
>('accounting.get-entry-lookups.v1')

export const CreateJournalEntry = defineCommand<JournalEntryInput, JournalEntryDetailDto>(
  'accounting.create-journal-entry.v1'
)
/** Yalnızca taslak; satırların tamamı değişir. */
export const UpdateJournalEntry = defineCommand<JournalEntryInput & Ref, JournalEntryDetailDto>(
  'accounting.update-journal-entry.v1'
)
export const DeleteJournalEntry = defineCommand<{ readonly id: string }, void>('accounting.delete-journal-entry.v1')
/** Tutarı onay eşiğine ulaşan fiş onaya gider (`approvalRequestId` dolar) ve onaylanınca kesinleşir. */
export const PostJournalEntry = defineCommand<Ref, JournalEntryDetailDto>('accounting.post-journal-entry.v1')
/** Ters fişi kesinleştirir ve döner; tarih verilmezse bugün (asıl fişten önce olamaz). */
export const ReverseJournalEntry = defineCommand<
  Ref & { readonly reason: string; readonly date?: string },
  JournalEntryDetailDto
>('accounting.reverse-journal-entry.v1')
