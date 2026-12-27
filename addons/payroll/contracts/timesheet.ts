/** Puantajlar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Kaynak seçenekleri */
export const TimesheetSourceOptions = translated([
  { value: 'auto', label: 'Otomatik' },
  { value: 'manual', label: 'Elle düzeltildi' },
] as const)
export type TimesheetSource = (typeof TimesheetSourceOptions)[number]['value']

/** Eksik gün nedeni seçenekleri */
export const TimesheetMissingDayCodeOptions = translated([
  { value: '01', label: 'İstirahat' },
  { value: '03', label: 'Disiplin cezası' },
  { value: '04', label: 'Gözaltına alınma' },
  { value: '05', label: 'Tutukluluk' },
  { value: '06', label: 'Kısmi istihdam' },
  { value: '07', label: 'Puantaj kayıtları' },
  { value: '08', label: 'Grev' },
  { value: '09', label: 'Lokavt' },
  { value: '10', label: 'Genel hayatı etkileyen olaylar' },
  { value: '11', label: 'Doğal afet' },
  { value: '12', label: 'Birden fazla' },
  { value: '13', label: 'Diğer nedenler' },
  { value: '15', label: 'Devamsızlık' },
  { value: '16', label: 'Fesih tarihinde çalışmamış' },
  { value: '17', label: 'Ev hizmetlerinde 30 günden az çalışma' },
  { value: '18', label: 'Kısa çalışma ödeneği' },
  { value: '19', label: 'Ücretsiz doğum izni' },
  { value: '20', label: 'Ücretsiz yol izni' },
  { value: '21', label: 'Diğer ücretsiz izin' },
  { value: '22', label: '5434 SK Ek 76, Geçici 192' },
  { value: '23', label: 'Yarım çalışma ödeneği' },
  { value: '24', label: 'Yarım çalışma ödeneği ve diğer nedenler' },
  { value: '25', label: 'Diğer belge ya da kanun türlerinden gün tamamlama' },
  { value: '26', label: 'Kısmi istihdama izin verilen yabancı' },
  { value: '27', label: 'Kısa çalışma ödeneği ve diğer nedenler' },
] as const)
export type TimesheetMissingDayCode = (typeof TimesheetMissingDayCodeOptions)[number]['value']

export interface TimesheetDto {
  readonly id: string
  readonly periodId: string
  readonly employeeId: string
  readonly source: TimesheetSource | null
  readonly sgkDays: number | null
  readonly employedDays: number
  readonly workedDays: number | null
  readonly weekendDays: number | null
  readonly holidayDays: number | null
  readonly paidLeaveDays: number | null
  readonly unpaidLeaveDays: number | null
  readonly sickDays: number | null
  readonly missingDayCode: TimesheetMissingDayCode | null
  readonly overtimeHours: string | null
  readonly excessHours: string | null
  readonly holidayWorkDays: string | null
  readonly note: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TimesheetInput {
  readonly periodId: string
  readonly employeeId: string
  readonly employedDays: number
  readonly workedDays?: number
  readonly weekendDays?: number
  readonly holidayDays?: number
  readonly paidLeaveDays?: number
  readonly unpaidLeaveDays?: number
  readonly sickDays?: number
  readonly missingDayCode?: TimesheetMissingDayCode
  readonly overtimeHours?: string
  readonly excessHours?: string
  readonly holidayWorkDays?: string
  readonly note?: string
}

/** İzin: payroll.timesheet.read */
export const ListTimesheets = defineQuery<Record<string, never>, TimesheetDto[]>('payroll.list-timesheets.v1')
/** İzin: payroll.timesheet.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTimesheets = defineQuery<{ readonly grid: PageRequest }, PageResult<TimesheetDto>>('payroll.page-timesheets.v1')
/** İzin: payroll.timesheet.read */
export const GetTimesheet = defineQuery<{ readonly id: string }, TimesheetDto>('payroll.get-timesheet.v1')
/** İzin: payroll.timesheet.create */
export const CreateTimesheet = defineCommand<TimesheetInput, TimesheetDto>('payroll.create-timesheet.v1')
/** İzin: payroll.timesheet.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTimesheet = defineCommand<
  TimesheetInput & { readonly id: string; readonly version: number },
  TimesheetDto
>('payroll.update-timesheet.v1')
/** İzin: payroll.timesheet.delete */
export const DeleteTimesheet = defineCommand<{ readonly id: string }, void>('payroll.delete-timesheet.v1')
/** İzin: payroll.timesheet.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTimesheetLinkChoices = defineQuery<
  { readonly source: 'hrEmployee' },
  Array<{ readonly value: string; readonly label: string }>
>('payroll.list-timesheet-link-choices.v1')
export interface TimesheetTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: payroll.timesheet.read. Kaydın geçmişi, en yeni önce. */
export const GetTimesheetTimeline = defineQuery<{ readonly id: string }, TimesheetTimelineItem[]>('payroll.get-timesheet-timeline.v1')
