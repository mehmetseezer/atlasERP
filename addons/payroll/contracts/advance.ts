/** Avanslar sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface AdvanceDto {
  readonly id: string
  readonly number: string
  readonly employeeId: string
  readonly paidOn: string
  readonly amount: string
  readonly installments: number
  readonly remaining: string | null
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AdvanceInput {
  readonly employeeId: string
  readonly paidOn: string
  readonly amount: string
  readonly installments: number
  readonly notes?: string
}

/** İzin: payroll.advance.read */
export const ListAdvances = defineQuery<Record<string, never>, AdvanceDto[]>('payroll.list-advances.v1')
/** İzin: payroll.advance.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageAdvances = defineQuery<{ readonly grid: PageRequest }, PageResult<AdvanceDto>>('payroll.page-advances.v1')
/** İzin: payroll.advance.read */
export const GetAdvance = defineQuery<{ readonly id: string }, AdvanceDto>('payroll.get-advance.v1')
/** İzin: payroll.advance.create */
export const CreateAdvance = defineCommand<AdvanceInput, AdvanceDto>('payroll.create-advance.v1')
/** İzin: payroll.advance.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateAdvance = defineCommand<
  AdvanceInput & { readonly id: string; readonly version: number },
  AdvanceDto
>('payroll.update-advance.v1')
/** İzin: payroll.advance.delete */
export const DeleteAdvance = defineCommand<{ readonly id: string }, void>('payroll.delete-advance.v1')
/** İzin: payroll.advance.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListAdvanceLinkChoices = defineQuery<
  { readonly source: 'hrEmployee' },
  Array<{ readonly value: string; readonly label: string }>
>('payroll.list-advance-link-choices.v1')
export interface AdvanceTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: payroll.advance.read. Kaydın geçmişi, en yeni önce. */
export const GetAdvanceTimeline = defineQuery<{ readonly id: string }, AdvanceTimelineItem[]>('payroll.get-advance-timeline.v1')
