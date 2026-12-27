/** SGK teşvikleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Hesap seçenekleri */
export const IncentiveMethodOptions = translated([
  { value: 'points', label: 'Matrahın yüzdesi kadar indirim' },
  { value: 'share', label: 'İşveren payının yüzdesi kadar indirim' },
] as const)
export type IncentiveMethod = (typeof IncentiveMethodOptions)[number]['value']

/** Matrah seçenekleri */
export const IncentiveBaseOptions = translated([
  { value: 'actual', label: 'Prime esas kazanç' },
  { value: 'minimum', label: 'Prime esas kazanç alt sınırı' },
] as const)
export type IncentiveBase = (typeof IncentiveBaseOptions)[number]['value']

export interface IncentiveDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly lawNo: string
  readonly documentType: string
  readonly method: IncentiveMethod
  readonly rate: string
  readonly base: IncentiveBase
  readonly validFrom: string
  readonly validTo: string | null
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface IncentiveInput {
  readonly code: string
  readonly name: string
  readonly lawNo?: string
  readonly documentType?: string
  readonly method: IncentiveMethod
  readonly rate: string
  readonly base: IncentiveBase
  readonly validFrom: string
  readonly validTo?: string
  readonly isActive?: boolean
}

/** İzin: payroll.incentive.read */
export const ListIncentives = defineQuery<Record<string, never>, IncentiveDto[]>('payroll.list-incentives.v1')
/** İzin: payroll.incentive.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageIncentives = defineQuery<{ readonly grid: PageRequest }, PageResult<IncentiveDto>>('payroll.page-incentives.v1')
/** İzin: payroll.incentive.read */
export const GetIncentive = defineQuery<{ readonly id: string }, IncentiveDto>('payroll.get-incentive.v1')
/** İzin: payroll.incentive.create */
export const CreateIncentive = defineCommand<IncentiveInput, IncentiveDto>('payroll.create-incentive.v1')
/** İzin: payroll.incentive.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateIncentive = defineCommand<
  IncentiveInput & { readonly id: string; readonly version: number },
  IncentiveDto
>('payroll.update-incentive.v1')
/** İzin: payroll.incentive.delete */
export const DeleteIncentive = defineCommand<{ readonly id: string }, void>('payroll.delete-incentive.v1')
export interface IncentiveTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: payroll.incentive.read. Kaydın geçmişi, en yeni önce. */
export const GetIncentiveTimeline = defineQuery<{ readonly id: string }, IncentiveTimelineItem[]>('payroll.get-incentive-timeline.v1')
