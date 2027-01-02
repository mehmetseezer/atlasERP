/** Kıdem ve ihbar hesabı sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'
import type { PayrollLetterheadDto } from './slip.ts'

export interface TerminationDto {
  readonly id: string
  readonly number: string
  readonly employeeId: string
  readonly hiredOn: string
  readonly lastDay: string
  readonly monthlyWage: string | null
  readonly benefits: string | null
  readonly severanceDue: boolean
  readonly noticeDue: boolean
  readonly unusedLeaveDays: string | null
  readonly seniorityDays: number | null
  readonly noticeWeeks: number | null
  readonly severance: string | null
  readonly noticePay: string | null
  readonly leavePay: string | null
  readonly sgkTotal: string | null
  readonly sgkBase: string | null
  readonly sgkEmployer: string | null
  readonly taxBase: string | null
  readonly incomeTax: string | null
  readonly stampTax: string | null
  readonly net: string | null
  /** Son geri almanın nedeni */
  readonly reverseReason: string
  readonly notes: string
  readonly status: TerminationStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TerminationInput {
  readonly employeeId: string
  readonly hiredOn: string
  readonly lastDay: string
  readonly monthlyWage?: string
  readonly benefits?: string
  readonly severanceDue?: boolean
  readonly noticeDue?: boolean
  readonly unusedLeaveDays?: string
  readonly notes?: string
}

/** İzin: payroll.termination.read */
export const ListTerminations = defineQuery<Record<string, never>, TerminationDto[]>('payroll.list-terminations.v1')
/** İzin: payroll.termination.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTerminations = defineQuery<{ readonly grid: PageRequest }, PageResult<TerminationDto>>('payroll.page-terminations.v1')
/** İzin: payroll.termination.read */
export const GetTermination = defineQuery<{ readonly id: string }, TerminationDto>('payroll.get-termination.v1')
/** İzin: payroll.termination.create */
export const CreateTermination = defineCommand<TerminationInput, TerminationDto>('payroll.create-termination.v1')
/** İzin: payroll.termination.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTermination = defineCommand<
  TerminationInput & { readonly id: string; readonly version: number },
  TerminationDto
>('payroll.update-termination.v1')
/** İzin: payroll.termination.delete */
export const DeleteTermination = defineCommand<{ readonly id: string }, void>('payroll.delete-termination.v1')

export type TerminationStatus = 'draft' | 'approved'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const TerminationMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'approved', label: 'Kesinleşti', tone: 'success' },
  ],
  transitions: [
    { id: 'approve', label: 'Kesinleştir', from: ['draft'], to: 'approved', group: 'Onay' },
    { id: 'reverse', label: 'Kesinleşmeyi geri al', from: ['approved'], to: 'draft', group: 'Onay' },
  ],
} as const satisfies {
  initial: TerminationStatus
  states: ReadonlyArray<{ id: TerminationStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly TerminationStatus[]; to: TerminationStatus; group: string }>
})

/** İzin: payroll.termination.approve. Kesinleştir: draft → approved */
export const ApproveTermination = defineCommand<{ readonly id: string; readonly version: number }, TerminationDto>(
  'payroll.approve-termination.v1'
)
/** İzin: payroll.termination.reverse. Kesinleşmeyi geri al: approved → draft. Ödenmiş talep varsa önce ödeme fişi iptal edilir. */
export const ReverseTermination = defineCommand<
  { readonly id: string; readonly version: number; readonly reverseReason: string },
  TerminationDto
>('payroll.reverse-termination.v1')
/** İzin: payroll.termination.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTerminationLinkChoices = defineQuery<
  { readonly source: 'hrEmployee' },
  Array<{ readonly value: string; readonly label: string }>
>('payroll.list-termination-link-choices.v1')
export interface TerminationTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: payroll.termination.read. Kaydın geçmişi, en yeni önce. */
export const GetTerminationTimeline = defineQuery<{ readonly id: string }, TerminationTimelineItem[]>('payroll.get-termination-timeline.v1')

export interface TerminationReleaseDto {
  readonly company: PayrollLetterheadDto
  readonly employeeName: string
  readonly number: string
  readonly hiredOn: string
  readonly lastDay: string
  readonly severance: string
  readonly noticePay: string
  readonly leavePay: string
  readonly unusedLeaveDays: string
  readonly sgk: string
  readonly incomeTax: string
  readonly stampTax: string
  readonly net: string
  /** İbranamenin imzalanabileceği ilk gün (6098 md. 420) */
  readonly releaseFrom: string
  readonly isApproved: boolean
}
/** İzin: payroll.termination.read. Türü ve tutarı yazılı alacaklarla ibraname. */
export const GetTerminationRelease = defineQuery<{ readonly id: string }, TerminationReleaseDto>('payroll.get-termination-release.v1')
