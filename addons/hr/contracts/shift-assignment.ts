/** Vardiya atamaları sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface ShiftAssignmentDto {
  readonly id: string
  readonly employeeId: string
  readonly shiftId: string
  readonly startDate: string
  readonly endDate: string | null
  readonly plannedByUserId: string | null
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ShiftAssignmentInput {
  readonly employeeId: string
  readonly shiftId: string
  readonly startDate: string
  readonly endDate?: string
  readonly plannedByUserId?: string
  readonly notes?: string
}

/** İzin: hr.shift-assignment.read */
export const ListShiftAssignments = defineQuery<Record<string, never>, ShiftAssignmentDto[]>('hr.list-shift-assignments.v1')
/** İzin: hr.shift-assignment.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageShiftAssignments = defineQuery<{ readonly grid: PageRequest }, PageResult<ShiftAssignmentDto>>('hr.page-shift-assignments.v1')
/** İzin: hr.shift-assignment.read */
export const GetShiftAssignment = defineQuery<{ readonly id: string }, ShiftAssignmentDto>('hr.get-shift-assignment.v1')
/** İzin: hr.shift-assignment.create */
export const CreateShiftAssignment = defineCommand<ShiftAssignmentInput, ShiftAssignmentDto>('hr.create-shift-assignment.v1')
/** İzin: hr.shift-assignment.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateShiftAssignment = defineCommand<
  ShiftAssignmentInput & { readonly id: string; readonly version: number },
  ShiftAssignmentDto
>('hr.update-shift-assignment.v1')
/** İzin: hr.shift-assignment.delete */
export const DeleteShiftAssignment = defineCommand<{ readonly id: string }, void>('hr.delete-shift-assignment.v1')
/** İzin: hr.shift-assignment.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListShiftAssignmentLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('hr.list-shift-assignment-link-choices.v1')
export interface ShiftAssignmentTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: hr.shift-assignment.read. Kaydın geçmişi, en yeni önce. */
export const GetShiftAssignmentTimeline = defineQuery<{ readonly id: string }, ShiftAssignmentTimelineItem[]>('hr.get-shift-assignment-timeline.v1')
