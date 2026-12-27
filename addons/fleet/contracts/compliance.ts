/** Yasal takip sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Tür seçenekleri */
export const ComplianceTypeOptions = translated([
  { value: 'inspection', label: 'Muayene (TÜVTÜRK)' },
  { value: 'traffic_insurance', label: 'Trafik sigortası' },
  { value: 'casco', label: 'Kasko' },
  { value: 'mtv', label: 'MTV taksiti' },
  { value: 'emission', label: 'Egzoz emisyon' },
] as const)
export type ComplianceType = (typeof ComplianceTypeOptions)[number]['value']

export interface ComplianceDto {
  readonly id: string
  readonly number: string
  readonly vehicleId: string
  readonly driverUserId: string | null
  readonly type: ComplianceType
  readonly validFrom: string
  readonly validTo: string | null
  readonly policyNo: string
  readonly insurer: string
  readonly amount: string | null
  readonly paidOn: string | null
  readonly remindedDays: number | null
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ComplianceInput {
  readonly vehicleId: string
  readonly type: ComplianceType
  readonly validFrom: string
  readonly validTo?: string
  readonly policyNo?: string
  readonly insurer?: string
  readonly amount?: string
  readonly paidOn?: string
  readonly notes?: string
}

/** İzin: fleet.compliance.read */
export const ListCompliances = defineQuery<Record<string, never>, ComplianceDto[]>('fleet.list-compliances.v1')
/** İzin: fleet.compliance.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCompliances = defineQuery<{ readonly grid: PageRequest }, PageResult<ComplianceDto>>('fleet.page-compliances.v1')
/** İzin: fleet.compliance.read */
export const GetCompliance = defineQuery<{ readonly id: string }, ComplianceDto>('fleet.get-compliance.v1')
/** İzin: fleet.compliance.create */
export const CreateCompliance = defineCommand<ComplianceInput, ComplianceDto>('fleet.create-compliance.v1')
/** İzin: fleet.compliance.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCompliance = defineCommand<
  ComplianceInput & { readonly id: string; readonly version: number },
  ComplianceDto
>('fleet.update-compliance.v1')
/** İzin: fleet.compliance.delete */
export const DeleteCompliance = defineCommand<{ readonly id: string }, void>('fleet.delete-compliance.v1')
/** İzin: fleet.compliance.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListComplianceLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('fleet.list-compliance-link-choices.v1')
export interface ComplianceTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: fleet.compliance.read. Kaydın geçmişi, en yeni önce. */
export const GetComplianceTimeline = defineQuery<{ readonly id: string }, ComplianceTimelineItem[]>('fleet.get-compliance-timeline.v1')
