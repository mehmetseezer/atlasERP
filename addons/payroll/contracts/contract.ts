/** Ücret tanımları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Ücret türü seçenekleri */
export const ContractWageTypeOptions = translated([
  { value: 'gross', label: 'Brüt' },
  { value: 'net', label: 'Net' },
] as const)
export type ContractWageType = (typeof ContractWageTypeOptions)[number]['value']

/** Ücret dönemi seçenekleri */
export const ContractWagePeriodOptions = translated([
  { value: 'monthly', label: 'Aylık' },
  { value: 'daily', label: 'Günlük' },
  { value: 'hourly', label: 'Saatlik' },
] as const)
export type ContractWagePeriod = (typeof ContractWagePeriodOptions)[number]['value']

/** SGK durumu seçenekleri */
export const ContractSgkStatusOptions = translated([
  { value: 'normal', label: 'Normal (4/a)' },
  { value: 'retired', label: 'Emekli (SGDP)' },
  { value: 'trainee', label: 'Çırak ya da stajyer' },
] as const)
export type ContractSgkStatus = (typeof ContractSgkStatusOptions)[number]['value']

/** Engellilik derecesi seçenekleri */
export const ContractDisabilityDegreeOptions = translated([
  { value: '1', label: '1. derece' },
  { value: '2', label: '2. derece' },
  { value: '3', label: '3. derece' },
] as const)
export type ContractDisabilityDegree = (typeof ContractDisabilityDegreeOptions)[number]['value']

export interface ContractDto {
  readonly id: string
  readonly number: string
  readonly employeeId: string
  readonly validFrom: string
  readonly isMinimumWage: boolean
  readonly wageType: ContractWageType
  readonly wagePeriod: ContractWagePeriod
  readonly amount: string | null
  readonly sgkStatus: ContractSgkStatus
  readonly incentiveId: string | null
  readonly disabilityDegree: ContractDisabilityDegree | null
  readonly besRate: string | null
  readonly openingTaxBase: string | null
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ContractInput {
  readonly employeeId: string
  readonly validFrom: string
  readonly isMinimumWage?: boolean
  readonly wageType: ContractWageType
  readonly wagePeriod: ContractWagePeriod
  readonly amount?: string
  readonly sgkStatus: ContractSgkStatus
  readonly incentiveId?: string
  readonly disabilityDegree?: ContractDisabilityDegree
  readonly besRate?: string
  readonly openingTaxBase?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: payroll.contract.read */
export const ListContracts = defineQuery<Record<string, never>, ContractDto[]>('payroll.list-contracts.v1')
/** İzin: payroll.contract.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageContracts = defineQuery<{ readonly grid: PageRequest }, PageResult<ContractDto>>('payroll.page-contracts.v1')
/** İzin: payroll.contract.read */
export const GetContract = defineQuery<{ readonly id: string }, ContractDto>('payroll.get-contract.v1')
/** İzin: payroll.contract.create */
export const CreateContract = defineCommand<ContractInput, ContractDto>('payroll.create-contract.v1')
/** İzin: payroll.contract.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateContract = defineCommand<
  ContractInput & { readonly id: string; readonly version: number },
  ContractDto
>('payroll.update-contract.v1')
/** İzin: payroll.contract.delete */
export const DeleteContract = defineCommand<{ readonly id: string }, void>('payroll.delete-contract.v1')
/** İzin: payroll.contract.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListContractLinkChoices = defineQuery<
  { readonly source: 'hrEmployee' },
  Array<{ readonly value: string; readonly label: string }>
>('payroll.list-contract-link-choices.v1')
export interface ContractTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: payroll.contract.read. Kaydın geçmişi, en yeni önce. */
export const GetContractTimeline = defineQuery<{ readonly id: string }, ContractTimelineItem[]>('payroll.get-contract-timeline.v1')
/** İzin: payroll.contract.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetContractCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'payroll.get-contract-custom-fields.v1'
)
