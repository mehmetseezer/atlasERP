/** İcralar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Tür seçenekleri */
export const GarnishmentKindOptions = translated([
  { value: 'execution', label: 'İcra' },
  { value: 'alimony', label: 'Nafaka' },
] as const)
export type GarnishmentKind = (typeof GarnishmentKindOptions)[number]['value']

export interface GarnishmentDto {
  readonly id: string
  readonly employeeId: string
  readonly kind: GarnishmentKind
  readonly fileNo: string
  readonly office: string
  readonly receivedOn: string
  readonly total: string | null
  readonly monthlyAmount: string | null
  readonly rate: string | null
  readonly remaining: string | null
  readonly priority: number
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface GarnishmentInput {
  readonly employeeId: string
  readonly kind: GarnishmentKind
  readonly fileNo: string
  readonly office: string
  readonly receivedOn: string
  readonly total?: string
  readonly monthlyAmount?: string
  readonly rate?: string
  readonly priority: number
  readonly isActive?: boolean
}

/** İzin: payroll.garnishment.read */
export const ListGarnishments = defineQuery<Record<string, never>, GarnishmentDto[]>('payroll.list-garnishments.v1')
/** İzin: payroll.garnishment.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageGarnishments = defineQuery<{ readonly grid: PageRequest }, PageResult<GarnishmentDto>>('payroll.page-garnishments.v1')
/** İzin: payroll.garnishment.read */
export const GetGarnishment = defineQuery<{ readonly id: string }, GarnishmentDto>('payroll.get-garnishment.v1')
/** İzin: payroll.garnishment.create */
export const CreateGarnishment = defineCommand<GarnishmentInput, GarnishmentDto>('payroll.create-garnishment.v1')
/** İzin: payroll.garnishment.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateGarnishment = defineCommand<
  GarnishmentInput & { readonly id: string; readonly version: number },
  GarnishmentDto
>('payroll.update-garnishment.v1')
/** İzin: payroll.garnishment.delete */
export const DeleteGarnishment = defineCommand<{ readonly id: string }, void>('payroll.delete-garnishment.v1')
/** İzin: payroll.garnishment.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListGarnishmentLinkChoices = defineQuery<
  { readonly source: 'hrEmployee' },
  Array<{ readonly value: string; readonly label: string }>
>('payroll.list-garnishment-link-choices.v1')
export interface GarnishmentTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: payroll.garnishment.read. Kaydın geçmişi, en yeni önce. */
export const GetGarnishmentTimeline = defineQuery<{ readonly id: string }, GarnishmentTimelineItem[]>('payroll.get-garnishment-timeline.v1')
