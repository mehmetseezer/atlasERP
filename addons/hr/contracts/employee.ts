/** Personeller sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import {
  defineCommand,
  definePanelSlot,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
} from '@atlas/sdk'

/** Durum seçenekleri */
export const EmployeeStageOptions = translated([
  { value: 'candidate', label: 'İşe giriş hazırlığı' },
  { value: 'active', label: 'Çalışıyor' },
  { value: 'terminated', label: 'Ayrıldı' },
] as const)
export type EmployeeStage = (typeof EmployeeStageOptions)[number]['value']

/** Cinsiyet seçenekleri */
export const EmployeeGenderOptions = translated([
  { value: 'female', label: 'Kadın' },
  { value: 'male', label: 'Erkek' },
] as const)
export type EmployeeGender = (typeof EmployeeGenderOptions)[number]['value']

/** Medeni durum seçenekleri */
export const EmployeeMaritalStatusOptions = translated([
  { value: 'single', label: 'Bekar' },
  { value: 'married', label: 'Evli' },
] as const)
export type EmployeeMaritalStatus = (typeof EmployeeMaritalStatusOptions)[number]['value']

export interface EmployeeDto {
  readonly id: string
  readonly number: string
  readonly name: string
  readonly firstName: string
  readonly lastName: string
  readonly stage: EmployeeStage | null
  readonly departmentId: string | null
  readonly positionId: string | null
  readonly managerId: string | null
  readonly hiredOn: string | null
  readonly leftOn: string | null
  readonly birthDate: string
  readonly gender: EmployeeGender | null
  readonly maritalStatus: EmployeeMaritalStatus | null
  readonly childrenCount: number | null
  readonly email: string
  readonly phone: string
  readonly address: string
  readonly emergencyName: string
  readonly emergencyPhone: string
  readonly userId: string | null
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface EmployeeInput {
  readonly firstName: string
  readonly lastName: string
  readonly birthDate: string
  readonly gender?: EmployeeGender
  readonly maritalStatus?: EmployeeMaritalStatus
  readonly childrenCount?: number
  readonly email?: string
  readonly phone?: string
  readonly address?: string
  readonly emergencyName?: string
  readonly emergencyPhone?: string
  readonly userId?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: hr.employee.read */
export const ListEmployees = defineQuery<Record<string, never>, EmployeeDto[]>('hr.list-employees.v1')
/** İzin: hr.employee.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageEmployees = defineQuery<{ readonly grid: PageRequest }, PageResult<EmployeeDto>>('hr.page-employees.v1')
/** İzin: hr.employee.read */
export const GetEmployee = defineQuery<{ readonly id: string }, EmployeeDto>('hr.get-employee.v1')
/** İzin: hr.employee.create */
export const CreateEmployee = defineCommand<EmployeeInput, EmployeeDto>('hr.create-employee.v1')
/** İzin: hr.employee.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateEmployee = defineCommand<
  EmployeeInput & { readonly id: string; readonly version: number },
  EmployeeDto
>('hr.update-employee.v1')
/** İzin: hr.employee.delete */
export const DeleteEmployee = defineCommand<{ readonly id: string }, void>('hr.delete-employee.v1')
/** İzin: hr.employee.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListEmployeeLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('hr.list-employee-link-choices.v1')
/** Personel ekranında başka modüllerin paneli. */
export const EmployeePanel = definePanelSlot<{ readonly employeeId: string }>(
  'hr.employee-panel'
)
export interface EmployeeTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: hr.employee.read. Kaydın geçmişi, en yeni önce. */
export const GetEmployeeTimeline = defineQuery<{ readonly id: string }, EmployeeTimelineItem[]>('hr.get-employee-timeline.v1')
/** İzin: hr.employee.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetEmployeeCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'hr.get-employee-custom-fields.v1'
)
