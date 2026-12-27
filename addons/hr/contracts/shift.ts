/** Vardiyalar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface ShiftDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly startTime: string
  readonly endTime: string
  readonly breakMinutes: number
  readonly monday: boolean
  readonly tuesday: boolean
  readonly wednesday: boolean
  readonly thursday: boolean
  readonly friday: boolean
  readonly saturday: boolean
  readonly sunday: boolean
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ShiftInput {
  readonly code: string
  readonly name: string
  readonly startTime: string
  readonly endTime: string
  readonly breakMinutes: number
  readonly monday?: boolean
  readonly tuesday?: boolean
  readonly wednesday?: boolean
  readonly thursday?: boolean
  readonly friday?: boolean
  readonly saturday?: boolean
  readonly sunday?: boolean
  readonly active?: boolean
}

/** İzin: hr.shift.read */
export const ListShifts = defineQuery<Record<string, never>, ShiftDto[]>('hr.list-shifts.v1')
/** İzin: hr.shift.read */
export const GetShift = defineQuery<{ readonly id: string }, ShiftDto>('hr.get-shift.v1')
/** İzin: hr.shift.create */
export const CreateShift = defineCommand<ShiftInput, ShiftDto>('hr.create-shift.v1')
/** İzin: hr.shift.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateShift = defineCommand<
  ShiftInput & { readonly id: string; readonly version: number },
  ShiftDto
>('hr.update-shift.v1')
/** İzin: hr.shift.delete */
export const DeleteShift = defineCommand<{ readonly id: string }, void>('hr.delete-shift.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultShifts: readonly ShiftInput[] = translated([
  { code: 'GUNDUZ', name: 'Gündüz', startTime: '08:00', endTime: '16:00', breakMinutes: 60, monday: true, tuesday: true, wednesday: true, thursday: true, friday: true, active: true },
  { code: 'AKSAM', name: 'Akşam', startTime: '16:00', endTime: '00:00', breakMinutes: 60, monday: true, tuesday: true, wednesday: true, thursday: true, friday: true, active: true },
  { code: 'GECE', name: 'Gece', startTime: '00:00', endTime: '08:00', breakMinutes: 60, monday: true, tuesday: true, wednesday: true, thursday: true, friday: true, active: true },
])
/** İzin: hr.shift.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultShifts = defineCommand<Record<string, never>, { readonly added: number }>('hr.load-default-shifts.v1')
