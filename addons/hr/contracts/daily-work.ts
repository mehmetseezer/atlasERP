/** İK'nın günü (ADR-0083): SGK bildirimleri, işe alış, çıkış planı, kontrol listesi, toplu işlemler ve çıktılar. */
import { translated } from '@atlas/kernel'
import { defineCommand, defineProviderPoint, defineQuery } from '@atlas/sdk'
import type { EmployeeInput } from './employee.ts'
import type { EmploymentDto, EmploymentInput } from './employment.ts'
import type { LeaveBalanceDto } from './people.ts'

// --- SGK bildirimleri ---------------------------------------------------------------------------

export const SgkFilingKindOptions = translated([
  { value: 'entry', label: 'İşe giriş bildirgesi' },
  { value: 'exit', label: 'İşten ayrılış bildirgesi' },
  { value: 'absence', label: 'Raporda çalışılmadığına dair bildirim' },
] as const)
export type SgkFilingKindDto = (typeof SgkFilingKindOptions)[number]['value']
export interface SgkFilingDto {
  readonly kind: SgkFilingKindDto
  /** İstihdam dönemi ya da izin talebi */
  readonly sourceId: string
  readonly sourceNo: string
  readonly employeeId: string
  readonly employeeNumber: string
  readonly employeeName: string
  /** İşe giriş günü, son çalışma günü ya da raporun son günü */
  readonly eventDate: string
  readonly dueDate: string
  /** `upcoming`: günü gelmemiş çıkış ya da süren rapor */
  readonly state: 'late' | 'due' | 'upcoming' | 'filed'
  /** Bildirildikten sonra tarih değişti; yeniden bildirilmeli */
  readonly changed: boolean
  readonly filedOn: string | null
  readonly reference: string
}
export interface SgkFilingsDto {
  /** Takip başlangıcı ayarlanmadıysa liste boştur */
  readonly started: boolean
  readonly pending: readonly SgkFilingDto[]
  /** En son verilen 50 bildirim */
  readonly filed: readonly SgkFilingDto[]
}
/** İzin: hr.sgk-filing.manage */
export const GetSgkFilings = defineQuery<Record<string, never>, SgkFilingsDto>('hr.get-sgk-filings.v1')
/** İzin: hr.sgk-filing.manage. Bildirimin SGK'ya verildiğini yazar; gönderim SGK ekranından yapılır. */
export const RecordSgkFiling = defineCommand<{ readonly kind: SgkFilingKindDto; readonly sourceId: string; readonly filedOn: string; readonly reference?: string }, void>('hr.record-sgk-filing.v1')
/** İzin: hr.sgk-filing.manage */
export const UndoSgkFiling = defineCommand<{ readonly kind: SgkFilingKindDto; readonly sourceId: string }, void>('hr.undo-sgk-filing.v1')

// --- Yapılacaklar -------------------------------------------------------------------------------

export interface HrTodoDto {
  readonly tone: 'danger' | 'warning' | 'info'
  readonly title: string
  readonly detail: string
  /** Uygulama içi adres; yoksa boş */
  readonly href: string
  readonly action: string
}
export interface HrAgendaDto {
  readonly todos: readonly HrTodoDto[]
  /** Kullanıcının görebildiği çalışan; personel izni yoksa null */
  readonly headcount: number | null
  /** Bugün tam ya da yarım gün izinliler; izin türü yazılmaz */
  readonly away: ReadonlyArray<{ readonly employeeId: string; readonly name: string; readonly until: string; readonly halfDay: boolean }> | null
  /** Kullanıcının kararını bekleyen izin ve masraf */
  readonly waiting: number
  /** Son günü geçen ve bekleyen SGK bildirimi; izni yoksa null */
  readonly sgk: { readonly late: number; readonly due: number } | null
  /** Yedi gün içindeki doğum günleri ile çalışma yıl dönümleri */
  readonly celebrations: ReadonlyArray<{ readonly employeeId: string; readonly name: string; readonly date: string; readonly kind: 'birthday' | 'anniversary'; readonly years: number }>
}
/** İzin: hr.workspace.read. Her bölüm kendi iznine ve kayıt kuralına uyar. */
export const GetHrAgenda = defineQuery<Record<string, never>, HrAgendaDto>('hr.get-agenda.v1')

// --- İşe giriş ve çıkış kontrol listesi -----------------------------------------------------------

export interface EmploymentStepDto {
  readonly key: string
  /** `info`: zorunlu değil ya da sırası gelmedi */
  readonly state: 'done' | 'todo' | 'late' | 'info'
  readonly title: string
  readonly detail: string
  readonly href: string
  readonly action: string
}
export interface EmploymentJourneyDto {
  readonly phase: 'entry' | 'exit' | 'none'
  readonly steps: readonly EmploymentStepDto[]
}
/** İzin: hr.employment.read. Saklanmaz; adımlar her okumada kaynağından bulunur. */
export const GetEmploymentJourney = defineQuery<{ readonly id: string }, EmploymentJourneyDto>('hr.get-employment-journey.v1')
/** Başka modüllerin giriş ve çıkış adımları (ör. bordro: ücret tanımı, çıkış hesabı). */
export const EmploymentSteps = defineProviderPoint<
  { readonly employeeId: string; readonly employmentId: string; readonly phase: 'entry' | 'exit'; readonly startDate: string; readonly endDate: string | null; readonly ended: boolean },
  readonly EmploymentStepDto[]
>('hr.employment-steps')

export interface ExitPlanDto {
  readonly employeeName: string
  readonly seniority: { readonly years: number; readonly months: number; readonly days: number }
  readonly noticeWeeks: number
  /** İhbar süresi çalışılarak doldurulursa son gün */
  readonly noticeLastDay: string
  /** Bildirim günü deneme süresi içindeyse ihbar gerekmez */
  readonly inProbation: boolean
  readonly fixedTerm: boolean
  readonly balance: LeaveBalanceDto
  /** İbranamenin imzalanabileceği ilk gün (6098 md. 420) */
  readonly releaseFrom: string
}
/** İzin: hr.employment.read. Tarihler boşsa kayıttaki, o da yoksa bugün esas alınır. */
export const GetExitPlan = defineQuery<{ readonly id: string; readonly noticeOn?: string; readonly endDate?: string }, ExitPlanDto>('hr.get-exit-plan.v1')

// --- İşe alış -----------------------------------------------------------------------------------

export interface HireInput {
  readonly person: EmployeeInput
  readonly nationalId?: string
  readonly iban?: string
  readonly job: Omit<EmploymentInput, 'employeeId'>
}
/** İzin: hr.employee.create; ayrıca istihdam açma ve TCKN ya da IBAN verildiyse kimlik izni. Dönem "Hazırlık" durumunda açılır. */
export const HireEmployee = defineCommand<HireInput, EmploymentDto>('hr.hire-employee.v1')

// --- Toplu personel aktarma ----------------------------------------------------------------------

export interface PeopleImportInput {
  readonly content: string
  /** Kalan izinlerin geçerli olduğu gün */
  readonly balanceDate: string
  /** Listede olmayan departman ve pozisyonlar açılsın */
  readonly createMissing?: boolean
}
export interface PeopleImportRowDto {
  readonly line: number
  readonly name: string
  readonly nationalId: string
  readonly birthDate: string
  readonly startDate: string
  readonly department: string
  readonly position: string
  readonly manager: string
  readonly leave: string
  readonly problem: string
}
export interface PeopleImportPreviewDto {
  readonly problem: string
  readonly rows: readonly PeopleImportRowDto[]
  readonly problemCount: number
  readonly newDepartments: readonly string[]
  readonly newPositions: readonly string[]
}
/** İzin: hr.employee.import */
export const PreviewPeopleImport = defineQuery<PeopleImportInput, PeopleImportPreviewDto>('hr.preview-people-import.v1')
/** İzin: hr.employee.import. Sorunlu satır varsa hiçbir kayıt oluşmaz. */
export const ImportPeople = defineCommand<PeopleImportInput, { readonly imported: number }>('hr.import-people.v1')

// --- Toplu izin ---------------------------------------------------------------------------------

export interface BulkLeaveInput {
  readonly typeId: string
  readonly startDate: string
  readonly endDate: string
  readonly halfDay?: boolean
  readonly reason?: string
}
export interface BulkLeaveRowDto {
  readonly employeeId: string
  readonly number: string
  readonly name: string
  readonly department: string
  readonly days: string
  readonly problem: string
}
/** İzin: hr.leave-request.bulk. Çalışan herkes için gün hesabı ve engel. */
export const PreviewBulkLeave = defineQuery<BulkLeaveInput & { readonly departmentId?: string }, BulkLeaveRowDto[]>('hr.preview-bulk-leave.v1')
/** İzin: hr.leave-request.bulk. Seçilenlere onaylı izin açar; engeli olan atlanır. */
export const CreateBulkLeave = defineCommand<BulkLeaveInput & { readonly employeeIds: readonly string[] }, { readonly created: number; readonly skipped: readonly string[] }>('hr.create-bulk-leave.v1')

// --- Çıktılar -----------------------------------------------------------------------------------

export interface HrLetterheadDto {
  readonly name: string
  readonly address: string
  readonly logoUrl: string
  readonly facts: ReadonlyArray<{ readonly label: string; readonly value: string }>
}
interface PersonFacts {
  readonly company: HrLetterheadDto
  readonly employeeName: string
  readonly employeeNumber: string
  readonly department: string
  readonly position: string
}
export interface WorkCertificateDto extends PersonFacts {
  readonly sgkNo: string
  readonly startDate: string
  /** Çalışan personelde null */
  readonly endDate: string | null
  readonly date: string
}
/** İzin: hr.employment.read. Ayrılana çalışma belgesi (4857 md. 28), çalışana çalışma yazısı. */
export const GetWorkCertificate = defineQuery<{ readonly id: string }, WorkCertificateDto>('hr.get-work-certificate.v1')
export interface LeaveFormDto extends PersonFacts {
  readonly number: string
  readonly typeName: string
  readonly startDate: string
  readonly endDate: string
  /** İzinden sonraki ilk iş günü */
  readonly returnDate: string
  readonly days: string
  readonly halfDay: boolean
  readonly reason: string
  readonly approverName: string
  readonly approved: boolean
  readonly balance: LeaveBalanceDto | null
  readonly date: string
}
/** İzin: hr.leave-request.read */
export const GetLeaveForm = defineQuery<{ readonly id: string }, LeaveFormDto>('hr.get-leave-form.v1')
export interface LeaveRegisterDto extends PersonFacts {
  readonly hiredOn: string | null
  readonly balance: LeaveBalanceDto
  readonly rows: ReadonlyArray<{ readonly date: string; readonly kind: 'grant' | 'use'; readonly source: string; readonly number: string; readonly endDate: string; readonly days: string; readonly remaining: string }>
}
/** İzin: hr.leave-request.read. Yıllık izin kayıt belgesi: hak edişler, kullanılan izinler ve kalan. */
export const GetLeaveRegister = defineQuery<{ readonly employeeId: string }, LeaveRegisterDto>('hr.get-leave-register.v1')
