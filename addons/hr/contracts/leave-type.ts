/** İzin türleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface LeaveTypeDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isPaid: boolean
  readonly affectsAnnual: boolean
  readonly requiresDocument: boolean
  readonly calendarDays: boolean
  readonly maxDays: number | null
  /** SGK'ya çalışılmadığı bildirilir (rapor, doğum) */
  readonly sgkReport: boolean
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface LeaveTypeInput {
  readonly code: string
  readonly name: string
  readonly isPaid?: boolean
  readonly affectsAnnual?: boolean
  readonly requiresDocument?: boolean
  readonly calendarDays?: boolean
  readonly maxDays?: number
  readonly sgkReport?: boolean
  readonly isActive?: boolean
}

/** İzin: hr.leave-type.read */
export const ListLeaveTypes = defineQuery<Record<string, never>, LeaveTypeDto[]>('hr.list-leave-types.v1')
/** İzin: hr.leave-type.read */
export const GetLeaveType = defineQuery<{ readonly id: string }, LeaveTypeDto>('hr.get-leave-type.v1')
/** İzin: hr.leave-type.create */
export const CreateLeaveType = defineCommand<LeaveTypeInput, LeaveTypeDto>('hr.create-leave-type.v1')
/** İzin: hr.leave-type.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateLeaveType = defineCommand<
  LeaveTypeInput & { readonly id: string; readonly version: number },
  LeaveTypeDto
>('hr.update-leave-type.v1')
/** İzin: hr.leave-type.delete */
export const DeleteLeaveType = defineCommand<{ readonly id: string }, void>('hr.delete-leave-type.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultLeaveTypes: readonly LeaveTypeInput[] = translated([
  { code: 'YILLIK', name: 'Yıllık ücretli izin', isPaid: true, affectsAnnual: true, isActive: true },
  { code: 'MAZERET', name: 'Mazeret izni', isPaid: true, isActive: true },
  { code: 'EVLILIK', name: 'Evlilik izni', isPaid: true, maxDays: 3, isActive: true },
  { code: 'BABALIK', name: 'Babalık izni', isPaid: true, maxDays: 10, isActive: true },
  { code: 'OLUM', name: 'Ölüm izni', isPaid: true, maxDays: 3, isActive: true },
  { code: 'DOGUM', name: 'Doğum izni', requiresDocument: true, calendarDays: true, maxDays: 168, sgkReport: true, isActive: true },
  { code: 'DOGUM-COGUL', name: 'Doğum izni (çoğul gebelik)', requiresDocument: true, calendarDays: true, maxDays: 182, sgkReport: true, isActive: true },
  { code: 'RAPOR', name: 'İstirahat raporu', requiresDocument: true, calendarDays: true, sgkReport: true, isActive: true },
  { code: 'UCRETSIZ', name: 'Ücretsiz izin', calendarDays: true, isActive: true },
])
/** İzin: hr.leave-type.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultLeaveTypes = defineCommand<Record<string, never>, { readonly added: number }>('hr.load-default-leave-types.v1')
