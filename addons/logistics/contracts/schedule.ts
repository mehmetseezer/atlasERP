/** Düzenli işler sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface ScheduleDto {
  readonly id: string
  readonly name: string
  readonly orderId: string
  readonly mon: boolean
  readonly tue: boolean
  readonly wed: boolean
  readonly thu: boolean
  readonly fri: boolean
  readonly sat: boolean
  readonly sun: boolean
  readonly leadDays: number
  readonly startsOn: string
  readonly endsOn: string | null
  readonly active: boolean
  /** Açılan son yükleme günü */
  readonly openedUntil: string | null
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ScheduleInput {
  readonly name: string
  readonly orderId: string
  readonly mon?: boolean
  readonly tue?: boolean
  readonly wed?: boolean
  readonly thu?: boolean
  readonly fri?: boolean
  readonly sat?: boolean
  readonly sun?: boolean
  readonly leadDays: number
  readonly startsOn: string
  readonly endsOn?: string
  readonly active?: boolean
}

/** İzin: logistics.schedule.read */
export const ListSchedules = defineQuery<Record<string, never>, ScheduleDto[]>('logistics.list-schedules.v1')
/** İzin: logistics.schedule.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageSchedules = defineQuery<{ readonly grid: PageRequest }, PageResult<ScheduleDto>>('logistics.page-schedules.v1')
/** İzin: logistics.schedule.read */
export const GetSchedule = defineQuery<{ readonly id: string }, ScheduleDto>('logistics.get-schedule.v1')
/** İzin: logistics.schedule.create */
export const CreateSchedule = defineCommand<ScheduleInput, ScheduleDto>('logistics.create-schedule.v1')
/** İzin: logistics.schedule.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateSchedule = defineCommand<
  ScheduleInput & { readonly id: string; readonly version: number },
  ScheduleDto
>('logistics.update-schedule.v1')
/** İzin: logistics.schedule.delete */
export const DeleteSchedule = defineCommand<{ readonly id: string }, void>('logistics.delete-schedule.v1')
