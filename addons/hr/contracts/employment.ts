/** İstihdam dönemleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import {
  defineCommand,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
  type StateTone,
} from '@atlas/sdk'

/** Sözleşme türü seçenekleri */
export const EmploymentContractTypeOptions = translated([
  { value: 'indefinite', label: 'Belirsiz süreli' },
  { value: 'fixed', label: 'Belirli süreli' },
] as const)
export type EmploymentContractType = (typeof EmploymentContractTypeOptions)[number]['value']

/** Çalışma şekli seçenekleri */
export const EmploymentWorkTypeOptions = translated([
  { value: 'full', label: 'Tam zamanlı' },
  { value: 'part', label: 'Yarı zamanlı' },
  { value: 'remote', label: 'Uzaktan' },
] as const)
export type EmploymentWorkType = (typeof EmploymentWorkTypeOptions)[number]['value']

export interface EmploymentDto {
  readonly id: string
  readonly number: string
  readonly employeeId: string
  readonly startDate: string
  readonly departmentId: string
  readonly positionId: string
  readonly managerId: string | null
  readonly contractType: EmploymentContractType
  readonly workType: EmploymentWorkType
  readonly probationEnd: string | null
  readonly sgkWorkplace: string
  readonly sgkNo: string
  /** Belirli süreli sözleşmenin bitişi */
  readonly contractEnd: string | null
  /** İstifa ya da fesih bildiriminin tarihi */
  readonly noticeOn: string | null
  readonly endDate: string | null
  readonly terminationCodeId: string | null
  readonly terminationReason: string
  readonly remainingLeave: string | null
  readonly status: EmploymentStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface EmploymentInput {
  readonly employeeId: string
  readonly startDate: string
  readonly departmentId: string
  readonly positionId: string
  readonly managerId?: string
  readonly contractType: EmploymentContractType
  readonly workType: EmploymentWorkType
  readonly probationEnd?: string
  readonly sgkWorkplace?: string
  readonly sgkNo?: string
  readonly contractEnd?: string
  readonly noticeOn?: string
  readonly endDate?: string
  readonly terminationCodeId?: string
  readonly terminationReason?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: hr.employment.read */
export const ListEmployments = defineQuery<Record<string, never>, EmploymentDto[]>('hr.list-employments.v1')
/** İzin: hr.employment.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageEmployments = defineQuery<{ readonly grid: PageRequest }, PageResult<EmploymentDto>>('hr.page-employments.v1')
/** İzin: hr.employment.read */
export const GetEmployment = defineQuery<{ readonly id: string }, EmploymentDto>('hr.get-employment.v1')
/** İzin: hr.employment.create */
export const CreateEmployment = defineCommand<EmploymentInput, EmploymentDto>('hr.create-employment.v1')
/** İzin: hr.employment.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateEmployment = defineCommand<
  EmploymentInput & { readonly id: string; readonly version: number },
  EmploymentDto
>('hr.update-employment.v1')
/** İzin: hr.employment.delete */
export const DeleteEmployment = defineCommand<{ readonly id: string }, void>('hr.delete-employment.v1')

export type EmploymentStatus = 'draft' | 'active' | 'ended'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const EmploymentMachine = translated({
  initial: 'draft',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['draft', 'active'],
  states: [
    { id: 'draft', label: 'Hazırlık' },
    { id: 'active', label: 'Çalışıyor', tone: 'success' },
    { id: 'ended', label: 'Ayrıldı' },
  ],
  transitions: [
    { id: 'start', label: 'İşe başlat', from: ['draft'], to: 'active', group: 'Süreç' },
    { id: 'terminate', label: 'İşten çıkar', from: ['active'], to: 'ended', group: 'Süreç' },
  ],
} as const satisfies {
  initial: EmploymentStatus
  editable: readonly EmploymentStatus[]
  states: ReadonlyArray<{ id: EmploymentStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly EmploymentStatus[]; to: EmploymentStatus; group: string }>
})

/** İzin: hr.employment.start. İşe başlat: draft → active */
export const StartEmployment = defineCommand<{ readonly id: string; readonly version: number }, EmploymentDto>(
  'hr.start-employment.v1'
)

/** İzin: hr.employment.terminate. İşten çıkar: active → ended */
export const TerminateEmployment = defineCommand<{ readonly id: string; readonly version: number }, EmploymentDto>(
  'hr.terminate-employment.v1'
)
export interface EmploymentTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: hr.employment.read. Kaydın geçmişi, en yeni önce. */
export const GetEmploymentTimeline = defineQuery<{ readonly id: string }, EmploymentTimelineItem[]>('hr.get-employment-timeline.v1')
/** İzin: hr.employment.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetEmploymentCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'hr.get-employment-custom-fields.v1'
)
