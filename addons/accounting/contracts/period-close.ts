/** Ay kapanışı ve defter mutabakatı sözleşmeleri (ADR-0082). Hepsi okunurken bulunur, saklanan adım durumu yoktur. */
import { defineQuery } from '@atlas/sdk'

export type CloseStepKeyDto =
  | 'documents'
  | 'payroll'
  | 'depreciation'
  | 'revaluation'
  | 'recurring'
  | 'events'
  | 'drafts'
  | 'reconciliation'
  | 'reversed'
  | 'document_info'
  | 'vat_return'
  | 'vat_offset'
/** `todo`: yapılmadan dönem kilitlenmemeli, `check`: bakılması önerilir */
export type CloseStepStateDto = 'done' | 'todo' | 'check'
export interface CloseStepDto {
  readonly key: CloseStepKeyDto
  readonly state: CloseStepStateDto
  readonly count: number
  /** Adımın ayrıntısı: belge türü ya da para birimi kodu, hesap, şablon adı */
  readonly items: ReadonlyArray<{ readonly code: string; readonly text: string; readonly value: string }>
}
export interface PeriodCloseDto {
  readonly id: string
  readonly name: string
  readonly startDate: string
  readonly endDate: string
  readonly status: 'open' | 'soft_locked' | 'locked'
  readonly financeLocked: boolean
  readonly yearClosed: boolean
  /** Dönem bitmemişse adımlar henüz tamamlanamaz */
  readonly ended: boolean
  /** İzin olmadığı ya da modül kurulu olmadığı için gösterilemeyen adım listede yoktur */
  readonly steps: readonly CloseStepDto[]
  /** Fişi olan, kilitlenmemiş önceki dönemler, eskiden yeniye */
  readonly earlierOpen: ReadonlyArray<{ readonly id: string; readonly name: string }>
  /** Aynı yılın hiç fişi olmayan, kilitlenmemiş önceki ayları; tam kilitte birlikte kilitlenir */
  readonly earlierEmpty: number
  readonly version: number
}
/** `id`: dönem. İzin: accounting.report.read */
export const GetPeriodClose = defineQuery<{ readonly id: string }, PeriodCloseDto>('accounting.get-period-close.v1')

export type ReconciliationKindDto = 'partner' | 'cashbox' | 'bank'
export interface ReconciliationRowDto {
  readonly kind: ReconciliationKindDto
  /** Fiş satırında cari, kasa ya da banka belirtilmemişse boş */
  readonly id: string
  readonly code: string
  readonly name: string
  /** Borç eksi alacak, TRY */
  readonly ledger: string
  readonly source: string
  readonly difference: string
  /** Finanstan gelmeyen fişler; fark çoğunlukla bunlardandır */
  readonly entries: ReadonlyArray<{ readonly id: string; readonly number: string; readonly date: string; readonly amount: string }>
  readonly entryCount: number
}
export interface ReconciliationGroupDto {
  readonly key: 'partners' | 'money'
  readonly accountCodes: readonly string[]
  readonly ledger: string
  readonly source: string
  readonly difference: string
  readonly rowCount: number
  /** Yalnızca farkı olan satırlar, farkı büyük olan önce */
  readonly rows: readonly ReconciliationRowDto[]
}
export interface ReconciliationDto {
  readonly date: string
  /** Finans raporlarını görme izni yoksa boş */
  readonly groups: readonly ReconciliationGroupDto[]
  readonly financeHidden: boolean
  readonly moneyHidden: boolean
  /** O güne kadarki, fişi oluşmamış olaylar */
  readonly failedEvents: number
}
/** Cari, kasa ve banka hesaplarının defterdeki bakiyesi finanstakiyle aynı mı? İzin: accounting.report.read */
export const GetReconciliation = defineQuery<{ readonly date?: string }, ReconciliationDto>('accounting.get-reconciliation.v1')
