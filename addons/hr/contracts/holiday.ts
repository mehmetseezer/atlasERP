/** Resmî tatiller sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface HolidayDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly date: string
  readonly halfDay: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface HolidayInput {
  readonly code: string
  readonly name: string
  readonly date: string
  readonly halfDay?: boolean
}

/** İzin: hr.holiday.read */
export const ListHolidays = defineQuery<Record<string, never>, HolidayDto[]>('hr.list-holidays.v1')
/** İzin: hr.holiday.read */
export const GetHoliday = defineQuery<{ readonly id: string }, HolidayDto>('hr.get-holiday.v1')
/** İzin: hr.holiday.create */
export const CreateHoliday = defineCommand<HolidayInput, HolidayDto>('hr.create-holiday.v1')
/** İzin: hr.holiday.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateHoliday = defineCommand<
  HolidayInput & { readonly id: string; readonly version: number },
  HolidayDto
>('hr.update-holiday.v1')
/** İzin: hr.holiday.delete */
export const DeleteHoliday = defineCommand<{ readonly id: string }, void>('hr.delete-holiday.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultHolidays: readonly HolidayInput[] = translated([
  { code: '2026-01-01', name: 'Yılbaşı', date: '2026-01-01', halfDay: false },
  { code: '2026-03-19', name: 'Ramazan Bayramı arifesi', date: '2026-03-19', halfDay: true },
  { code: '2026-03-20', name: 'Ramazan Bayramı 1. gün', date: '2026-03-20', halfDay: false },
  { code: '2026-03-21', name: 'Ramazan Bayramı 2. gün', date: '2026-03-21', halfDay: false },
  { code: '2026-03-22', name: 'Ramazan Bayramı 3. gün', date: '2026-03-22', halfDay: false },
  { code: '2026-04-23', name: 'Ulusal Egemenlik ve Çocuk Bayramı', date: '2026-04-23', halfDay: false },
  { code: '2026-05-01', name: 'Emek ve Dayanışma Günü', date: '2026-05-01', halfDay: false },
  { code: '2026-05-19', name: 'Atatürk\'ü Anma, Gençlik ve Spor Bayramı', date: '2026-05-19', halfDay: false },
  { code: '2026-05-26', name: 'Kurban Bayramı arifesi', date: '2026-05-26', halfDay: true },
  { code: '2026-05-27', name: 'Kurban Bayramı 1. gün', date: '2026-05-27', halfDay: false },
  { code: '2026-05-28', name: 'Kurban Bayramı 2. gün', date: '2026-05-28', halfDay: false },
  { code: '2026-05-29', name: 'Kurban Bayramı 3. gün', date: '2026-05-29', halfDay: false },
  { code: '2026-05-30', name: 'Kurban Bayramı 4. gün', date: '2026-05-30', halfDay: false },
  { code: '2026-07-15', name: 'Demokrasi ve Milli Birlik Günü', date: '2026-07-15', halfDay: false },
  { code: '2026-08-30', name: 'Zafer Bayramı', date: '2026-08-30', halfDay: false },
  { code: '2026-10-28', name: 'Cumhuriyet Bayramı arifesi', date: '2026-10-28', halfDay: true },
  { code: '2026-10-29', name: 'Cumhuriyet Bayramı', date: '2026-10-29', halfDay: false },
  { code: '2027-01-01', name: 'Yılbaşı', date: '2027-01-01', halfDay: false },
  { code: '2027-03-08', name: 'Ramazan Bayramı arifesi', date: '2027-03-08', halfDay: true },
  { code: '2027-03-09', name: 'Ramazan Bayramı 1. gün', date: '2027-03-09', halfDay: false },
  { code: '2027-03-10', name: 'Ramazan Bayramı 2. gün', date: '2027-03-10', halfDay: false },
  { code: '2027-03-11', name: 'Ramazan Bayramı 3. gün', date: '2027-03-11', halfDay: false },
  { code: '2027-04-23', name: 'Ulusal Egemenlik ve Çocuk Bayramı', date: '2027-04-23', halfDay: false },
  { code: '2027-05-01', name: 'Emek ve Dayanışma Günü', date: '2027-05-01', halfDay: false },
  { code: '2027-05-15', name: 'Kurban Bayramı arifesi', date: '2027-05-15', halfDay: true },
  { code: '2027-05-16', name: 'Kurban Bayramı 1. gün', date: '2027-05-16', halfDay: false },
  { code: '2027-05-17', name: 'Kurban Bayramı 2. gün', date: '2027-05-17', halfDay: false },
  { code: '2027-05-18', name: 'Kurban Bayramı 3. gün', date: '2027-05-18', halfDay: false },
  { code: '2027-05-19', name: 'Atatürk\'ü Anma, Gençlik ve Spor Bayramı / Kurban Bayramı 4. gün', date: '2027-05-19', halfDay: false },
  { code: '2027-07-15', name: 'Demokrasi ve Milli Birlik Günü', date: '2027-07-15', halfDay: false },
  { code: '2027-08-30', name: 'Zafer Bayramı', date: '2027-08-30', halfDay: false },
  { code: '2027-10-28', name: 'Cumhuriyet Bayramı arifesi', date: '2027-10-28', halfDay: true },
  { code: '2027-10-29', name: 'Cumhuriyet Bayramı', date: '2027-10-29', halfDay: false },
])
/** İzin: hr.holiday.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultHolidays = defineCommand<Record<string, never>, { readonly added: number }>('hr.load-default-holidays.v1')
