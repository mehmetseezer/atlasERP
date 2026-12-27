/** Vardiyalar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Durum seçenekleri */
export const ShiftStatusOptions = translated([
  { value: 'open', label: 'Açık' },
  { value: 'closing', label: 'Kapanıyor' },
  { value: 'closed', label: 'Kapandı' },
] as const)
export type ShiftStatus = (typeof ShiftStatusOptions)[number]['value']

export interface ShiftDto {
  readonly id: string
  readonly number: string
  readonly registerId: string
  readonly storeId: string
  readonly cashierId: string
  readonly status: ShiftStatus | null
  readonly openedAt: string
  readonly openingCash: string
  readonly closedAt: string
  readonly expectedCash: string | null
  readonly countedCash: string | null
  readonly difference: string | null
  readonly approvedById: string | null
  readonly zReportNo: string
  readonly receiptCount: number | null
  readonly salesTotal: string | null
  readonly returnTotal: string | null
  readonly cashTotal: string | null
  readonly cardTotal: string | null
  readonly giftTotal: string | null
  readonly invoiceId: string | null
  readonly returnInvoiceId: string | null
  readonly postError: string
  readonly note: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

/** İzin: pos.shift.read */
export const ListShifts = defineQuery<Record<string, never>, ShiftDto[]>('pos.list-shifts.v1')
/** İzin: pos.shift.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageShifts = defineQuery<{ readonly grid: PageRequest }, PageResult<ShiftDto>>('pos.page-shifts.v1')
/** İzin: pos.shift.read */
export const GetShift = defineQuery<{ readonly id: string }, ShiftDto>('pos.get-shift.v1')
export interface ShiftTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: pos.shift.read. Kaydın geçmişi, en yeni önce. */
export const GetShiftTimeline = defineQuery<{ readonly id: string }, ShiftTimelineItem[]>('pos.get-shift-timeline.v1')
