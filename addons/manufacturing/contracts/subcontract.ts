/** Fason operasyon (ADR-0019): malzemenin sevki, işin teslim alınması ve kalan malzemenin geri alınması. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { WorkOrderDto } from './work-order.ts'

interface SubcontractRef {
  readonly id: string
  /** İş emrinin sürümü */
  readonly version: number
  readonly operationId: string
}
/** İzin: manufacturing.subcontract.manage. Operasyonun kalan malzemesi için sevk emri açar; malzemesi yoksa işi gönderilmiş sayar. */
export const SendToSubcontractor = defineCommand<SubcontractRef, WorkOrderDto>('manufacturing.send-to-subcontractor.v1')

export interface ReceiveFromSubcontractorInput extends SubcontractRef {
  /** Bu teslimattaki sağlam miktar */
  readonly qtyDone: string
  readonly qtyScrap?: string
  /** Kalan miktar gelmeyecek: operasyon eksik kapanır */
  readonly last?: boolean
}
/** İzin: manufacturing.subcontract.manage. Fasoncudaki malzemeyi tüketir; planlanan miktara ulaşınca ya da son teslimatta operasyon kapanır. */
export const ReceiveFromSubcontractor = defineCommand<ReceiveFromSubcontractorInput, WorkOrderDto>('manufacturing.receive-from-subcontractor.v1')
/** İzin: manufacturing.subcontract.manage. Fasoncuda kalan malzemeyi depoya alır, doğrulanmamış sevk emirlerini iptal eder. */
export const TakeBackFromSubcontractor = defineCommand<SubcontractRef, WorkOrderDto>('manufacturing.take-back-from-subcontractor.v1')

export interface SubcontractJobDto {
  readonly workOrderId: string
  readonly number: string
  readonly variantId: string
  readonly operationName: string
  /** Fasoncu iş merkezinin adı */
  readonly workcenterName: string
  readonly qtyPlanned: string
  readonly qtyDone: string
  readonly qtyScrap: string
  /** Gönderilmemiş, sevk emri doğrulanmamış, fasoncuda */
  readonly stage: 'to_send' | 'shipping' | 'at_vendor'
  readonly sentAt: string | null
  /** Gönderimden sonra fason süresi kadar gün; gönderilmemişse null */
  readonly dueBack: string | null
  readonly late: boolean
  readonly serviceOrderNo: string
}
/** İzin: manufacturing.work-order.read. Kapanmamış fason operasyonlar; geri dönüş tarihine göre. */
export const ListSubcontractJobs = defineQuery<Record<string, never>, SubcontractJobDto[]>('manufacturing.list-subcontract-jobs.v1')
