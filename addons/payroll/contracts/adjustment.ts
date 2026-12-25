/** Değişken girişler sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface AdjustmentDto {
  readonly id: string
  readonly periodId: string
  readonly employeeId: string
  readonly itemId: string
  readonly amount: string
  readonly note: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AdjustmentInput {
  readonly periodId: string
  readonly employeeId: string
  readonly itemId: string
  readonly amount: string
  readonly note?: string
}

/** İzin: payroll.adjustment.read */
export const ListAdjustments = defineQuery<Record<string, never>, AdjustmentDto[]>('payroll.list-adjustments.v1')
/** İzin: payroll.adjustment.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageAdjustments = defineQuery<{ readonly grid: PageRequest }, PageResult<AdjustmentDto>>('payroll.page-adjustments.v1')
/** İzin: payroll.adjustment.read */
export const GetAdjustment = defineQuery<{ readonly id: string }, AdjustmentDto>('payroll.get-adjustment.v1')
/** İzin: payroll.adjustment.create */
export const CreateAdjustment = defineCommand<AdjustmentInput, AdjustmentDto>('payroll.create-adjustment.v1')
/** İzin: payroll.adjustment.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateAdjustment = defineCommand<
  AdjustmentInput & { readonly id: string; readonly version: number },
  AdjustmentDto
>('payroll.update-adjustment.v1')
/** İzin: payroll.adjustment.delete */
export const DeleteAdjustment = defineCommand<{ readonly id: string }, void>('payroll.delete-adjustment.v1')
/** İzin: payroll.adjustment.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListAdjustmentLinkChoices = defineQuery<
  { readonly source: 'hrEmployee' },
  Array<{ readonly value: string; readonly label: string }>
>('payroll.list-adjustment-link-choices.v1')
export interface AdjustmentTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: payroll.adjustment.read. Kaydın geçmişi, en yeni önce. */
export const GetAdjustmentTimeline = defineQuery<{ readonly id: string }, AdjustmentTimelineItem[]>('payroll.get-adjustment-timeline.v1')
