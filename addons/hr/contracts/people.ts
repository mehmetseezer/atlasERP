/**
 * Personel ve izin bilgisini okuyan sorgular ile şifreli kimlik bilgileri (Modül Kitapçığı hr, Sözleşmeler).
 * Bütün sorgular "kendisi ve ekibi" kuralına uyar; `read-all` izni ve sistem kimliği herkesi görür.
 */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { EmployeeDto } from './employee.ts'
import type { LeaveRequestDto } from './leave-request.ts'

/** İzin: hr.employee.read. Kullanıcının personel kaydı; yoksa null. */
export const GetEmployeeByUser = defineQuery<{ readonly userId: string }, EmployeeDto | null>('hr.get-employee-by-user.v1')

export interface EmployeeManagerDto {
  readonly employeeId: string
  readonly name: string
  /** Yöneticinin sistem kullanıcısı; bağlı değilse null */
  readonly userId: string | null
}
/** İzin: hr.employee.read. İstihdamdaki yönetici, yoksa departman zincirindeki ilk yönetici. */
export const GetManagerOf = defineQuery<{ readonly employeeId: string }, EmployeeManagerDto | null>('hr.get-manager-of.v1')

export interface LeaveDto {
  readonly leaveRequestId: string
  readonly leaveTypeCode: string
  readonly isPaid: boolean
  readonly startDate: string
  readonly endDate: string
  readonly halfDay: boolean
  readonly days: string
}
/** İzin: hr.leave-request.read. Aralığa değen onaylı izinler (iki uç dahil). */
export const GetLeaves = defineQuery<{ readonly employeeId: string; readonly from: string; readonly to: string }, LeaveDto[]>('hr.get-leaves.v1')
/** İzin: hr.leave-request.read */
export const IsOnLeave = defineQuery<{ readonly employeeId: string; readonly date: string }, boolean>('hr.is-on-leave.v1')

export interface WorkCalendarDayDto {
  readonly date: string
  /** İş gününün yüzdesi: 0 tatil, 50 yarım gün, 100 iş günü */
  readonly work: number
  readonly holiday: string | null
}
/** İzin istemez: tatil günleri kişisel bilgi değildir, süre hesaplayan modüller her kullanıcı adına okur. En çok iki yıl. */
export const GetWorkCalendar = defineQuery<{ readonly from: string; readonly to: string }, WorkCalendarDayDto[]>('hr.get-work-calendar.v1')

/**
 * İzin istemez ve yalnızca kullanıcı kimliklerini verir: iş atayan modüller izindeki kişiyi atlar. İznin türü ve
 * süresi dönmez. Tam gün süren onaylı izinler sayılır.
 */
export const ListAbsentUsers = defineQuery<{ readonly date: string }, readonly string[]>('hr.list-absent-users.v1')

/** Yıllık izin bakiyesi, gün. `remaining` onay bekleyenler düşülmüş hâlidir. */
export interface LeaveBalanceDto {
  readonly employeeId: string
  readonly entitled: string
  readonly used: string
  readonly pending: string
  readonly remaining: string
}
/** İzin: hr.leave-request.read */
export const GetLeaveBalance = defineQuery<{ readonly employeeId: string }, LeaveBalanceDto>('hr.get-leave-balance.v1')
export interface LeaveBalanceRowDto extends LeaveBalanceDto {
  readonly number: string
  readonly name: string
  readonly hiredOn: string | null
}
/** İzin: hr.leave-request.read. Çalışan personelin bakiyeleri. */
export const ListLeaveBalances = defineQuery<Record<string, never>, LeaveBalanceRowDto[]>('hr.list-leave-balances.v1')

/** Talep ekranındaki bilgi: bakiye, onaylayan ve uyarılar. */
export interface LeaveRequestCheckDto {
  readonly employeeName: string
  readonly approverName: string
  /** Kullanıcı bu talebi onaylayabilir, reddedebilir ve kısaltabilir */
  readonly canDecide: boolean
  /** Yalnızca yıllık izinden düşen türlerde; bu talep sayılmadan */
  readonly balance: LeaveBalanceDto | null
  readonly warnings: readonly string[]
}
/** İzin: hr.leave-request.read */
export const GetLeaveRequestCheck = defineQuery<{ readonly id: string }, LeaveRequestCheckDto>('hr.get-leave-request-check.v1')
/**
 * İzin: hr.leave-request.cancel. Erken dönüş: onaylı iznin bitişini öne alır, günü yeniden hesaplar ve
 * hr.leave-approved.v1 olayını yeni tarihlerle yeniden yayımlar.
 */
export const ShortenLeaveRequest = defineCommand<{ readonly id: string; readonly version: number; readonly endDate: string }, LeaveRequestDto>(
  'hr.shorten-leave-request.v1'
)

export interface DailyRunDto {
  readonly accrued: number
  readonly reminded: number
}
/** İzin: hr.leave-entitlement.create. Yıl dönümü gelen hak edişleri yazar; zamanlanmış iş her sabah çalıştırır. */
export const RunDaily = defineCommand<Record<string, never>, DailyRunDto>('hr.run-daily.v1')

/** Engellilik derecesi (vergi indirimi) */
export const DisabilityDegreeOptions = translated([
  { value: '1', label: '1. derece' },
  { value: '2', label: '2. derece' },
  { value: '3', label: '3. derece' },
] as const)
/** Maskeli hâli: TCKN'nin son iki, IBAN'ın son dört hanesi. Sağlık bilgisinin varlığı da gösterilmez. */
export interface EmployeeIdentityMaskedDto {
  readonly nationalId: string
  readonly iban: string
}
/** İzin: hr.employee.read */
export const GetEmployeeIdentity = defineQuery<{ readonly employeeId: string }, EmployeeIdentityMaskedDto>('hr.get-employee-identity.v1')
export interface EmployeeIdentityDto {
  readonly nationalId: string
  readonly iban: string
  /** '' ya da 1-3 */
  readonly disabilityDegree: string
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}
/**
 * İzin: hr.employee.sensitive. Görüntülemeyi denetim kaydına yazar; açık değer ardından bir dakika içinde
 * RevealEmployeeIdentity ile okunur. Değer komutun sonucunda dönmez: tekrar koruması sonuçları saklar.
 */
export const RecordIdentityView = defineCommand<{ readonly employeeId: string }, void>('hr.record-identity-view.v1')
/** İzin: hr.employee.sensitive ve önceden RecordIdentityView */
export const RevealEmployeeIdentity = defineQuery<{ readonly employeeId: string }, EmployeeIdentityDto>('hr.reveal-employee-identity.v1')
/** İzin: hr.employee.sensitive */
export const UpdateEmployeeIdentity = defineCommand<
  { readonly employeeId: string; readonly version: number; readonly nationalId?: string; readonly iban?: string; readonly disabilityDegree?: string },
  void
>('hr.update-employee-identity.v1')
