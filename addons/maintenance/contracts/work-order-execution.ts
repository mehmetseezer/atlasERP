/** Bakım iş emrinin uygulaması: kontrol listesi cevapları, parça, işçilik ve bulgudan açılan iş emri (ADR-0026). */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { ChecklistLineKind } from './checklist-line.ts'
import type { WorkOrderDto } from './work-order.ts'

export interface WorkOrderCheckDto {
  readonly id: string
  readonly sequence: number
  readonly question: string
  readonly kind: ChecklistLineKind
  readonly mandatory: boolean
  readonly unit: string
  readonly minValue: string | null
  readonly maxValue: string | null
  /** Uygun / uygun değil: yes, no · ölçüm: sayı · not: metin · cevaplanmadıysa boş */
  readonly answer: string
  readonly note: string
  readonly result: 'open' | 'ok' | 'failed'
}
export interface WorkOrderPartDto {
  readonly id: string
  /** Stok dışı parçada boş */
  readonly variantId: string
  readonly partName: string
  readonly plannedQty: string
  readonly issuedQty: string
  readonly value: string
  readonly warehouseId: string
  /** Son stok hareketinin numarası */
  readonly transferNo: string
}
export interface WorkOrderLaborDto {
  readonly id: string
  readonly userId: string
  readonly userName: string
  readonly workedOn: string
  readonly minutes: number
  readonly cost: string
  readonly note: string
}
export interface WorkOrderExecutionDto {
  readonly checks: readonly WorkOrderCheckDto[]
  readonly parts: readonly WorkOrderPartDto[]
  readonly labor: readonly WorkOrderLaborDto[]
  /** Uygun olmayan bulgulardan açılmış iş emri */
  readonly followUp: { readonly id: string; readonly number: string } | null
}

/** İzin: maintenance.work-order.read */
export const GetWorkOrderExecution = defineQuery<{ readonly id: string }, WorkOrderExecutionDto>('maintenance.get-work-order-execution.v1')

/** İzin: maintenance.work-order.execute. Verilen maddelerin cevabını yazar; boş cevap maddeyi yeniden açar. */
export const SaveWorkOrderChecks = defineCommand<
  { readonly id: string; readonly answers: ReadonlyArray<{ readonly checkId: string; readonly answer: string; readonly note?: string }> },
  void
>('maintenance.save-work-order-checks.v1')

/** İzin: maintenance.work-order.execute. Stok ürünü ya da stok dışı parça adı verilir. */
export const AddWorkOrderPart = defineCommand<
  { readonly id: string; readonly variantId?: string; readonly partName?: string; readonly qty: string },
  { readonly partId: string }
>('maintenance.add-work-order-part.v1')
/** İzin: maintenance.work-order.execute. Yalnızca kullanılmamış parça. */
export const RemoveWorkOrderPart = defineCommand<{ readonly id: string; readonly partId: string }, void>('maintenance.remove-work-order-part.v1')
/**
 * İzin: maintenance.work-order.execute. Stok ürünü depodan düşer (stok izni: stock.production.post) ve maliyeti stoktan
 * gelir; stok dışı parçada birim maliyet elle verilir.
 */
export const IssueWorkOrderPart = defineCommand<
  { readonly id: string; readonly partId: string; readonly qty: string; readonly warehouseId?: string; readonly unitCost?: string },
  void
>('maintenance.issue-work-order-part.v1')
/** İzin: maintenance.work-order.execute. Kullanılmayan parça depoya kendi maliyetiyle döner; takipli üründe lot verilir. */
export const ReturnWorkOrderPart = defineCommand<{ readonly id: string; readonly partId: string; readonly qty: string; readonly lot?: string }, void>(
  'maintenance.return-work-order-part.v1'
)

/** İzin: maintenance.work-order.execute. Kişi verilmezse oturumdaki kullanıcı; başkası için tümünü görme izni gerekir. */
export const AddWorkOrderLabor = defineCommand<
  { readonly id: string; readonly userId?: string; readonly workedOn: string; readonly minutes: number; readonly note?: string },
  void
>('maintenance.add-work-order-labor.v1')
/** İzin: maintenance.work-order.execute */
export const RemoveWorkOrderLabor = defineCommand<{ readonly id: string; readonly laborId: string }, void>('maintenance.remove-work-order-labor.v1')

/** İzin: maintenance.work-order.create. Uygun olmayan kontrol maddelerinden düzeltici iş emri açar (kural 7). */
export const CreateFollowUpWorkOrder = defineCommand<{ readonly id: string }, WorkOrderDto>('maintenance.create-follow-up-work-order.v1')

/** Başka modüllerin seçim listeleri; `installed: false` ise o modül kurulu değildir ve alan gösterilmez. */
export type OutsideSource = 'product' | 'warehouse' | 'workcenter' | 'asset'
export interface OutsideChoicesDto {
  readonly installed: boolean
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
}
/** İzin: maintenance.equipment.read */
export const ListOutsideChoices = defineQuery<{ readonly source: OutsideSource }, OutsideChoicesDto>('maintenance.list-outside-choices.v1')
