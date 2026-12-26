/** Dağıtım şablonları: gelecek aylara ait gider ve gelirlerin (180/280, 380/480) aylık fişleri. */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type RecurringKindDto = 'expense' | 'income'
export interface RecurringEntryInput {
  readonly name: string
  /** `expense`: bilanço hesabından gidere, `income`: bilanço hesabından gelire */
  readonly kind: RecurringKindDto
  readonly accountFrom: string
  readonly accountTo: string
  readonly costCenterId?: string
  readonly total: string
  /** YYYY-AA */
  readonly startMonth: string
  readonly months: number
}
export interface RecurringEntryDto {
  readonly id: string
  readonly name: string
  readonly kind: RecurringKindDto
  readonly accountFrom: string
  readonly accountTo: string
  readonly costCenterId: string | null
  readonly costCenterCode: string
  readonly total: string
  readonly startMonth: string
  readonly months: number
  readonly postedCount: number
  /** Kesinleşen fişlerin toplamı */
  readonly postedTotal: string
  readonly status: 'active' | 'done' | 'stopped'
  readonly version: number
}
export interface RecurringEntryDetailDto extends RecurringEntryDto {
  readonly accountFromName: string
  readonly accountToName: string
  readonly installments: ReadonlyArray<{
    readonly no: number
    readonly date: string
    readonly amount: string
    /** Geçerli fişi; ters kaydedilen ya da silinen fiş sayılmaz */
    readonly entry: { readonly id: string; readonly number: string; readonly status: 'draft' | 'posted' } | null
  }>
}
export interface RecurringRunDto {
  readonly posted: number
  /** Onay eşiğindeki tutarlar taslak açılır */
  readonly drafts: number
  readonly skipped: ReadonlyArray<{ readonly name: string; readonly date: string; readonly reason: string }>
}

/** İzin: accounting.entry.read */
export const ListRecurringEntries = defineQuery<Record<string, never>, RecurringEntryDto[]>('accounting.list-recurring-entries.v1')
export const GetRecurringEntry = defineQuery<{ readonly id: string }, RecurringEntryDetailDto>('accounting.get-recurring-entry.v1')
/** İzin: accounting.entry.create */
export const CreateRecurringEntry = defineCommand<RecurringEntryInput, RecurringEntryDetailDto>('accounting.create-recurring-entry.v1')
/** Kalan taksitleri durdurur ya da yeniden başlatır. İzin: accounting.entry.create */
export const SetRecurringEntryStopped = defineCommand<
  { readonly id: string; readonly version: number; readonly stopped: boolean },
  RecurringEntryDetailDto
>('accounting.set-recurring-entry-stopped.v1')
/** Yalnızca hiç fişi oluşmamış şablon silinir. İzin: accounting.entry.create */
export const DeleteRecurringEntry = defineCommand<{ readonly id: string }, void>('accounting.delete-recurring-entry.v1')
/** Verilen aya kadar (dahil) yazılmamış taksitlerin fişlerini oluşturur. İzin: accounting.entry.post */
export const RunRecurringEntries = defineCommand<{ readonly until: string }, RecurringRunDto>('accounting.run-recurring-entries.v1')
