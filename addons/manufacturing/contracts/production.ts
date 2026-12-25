/**
 * Üretimin yürütülmesi (Modül Kitapçığı manufacturing, iş kuralları 1-10): reçete patlatma, operasyonlar, malzeme
 * tüketimi, üretim bildirimi ve maliyet. Miktarlar stok biriminde, ölçek 3.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { BomDetailDto } from './bom.ts'
import type { WorkOrderDto } from './work-order.ts'

export interface MaterialNeedDto {
  readonly variantId: string
  readonly uomCode: string
  /** Rotadaki operasyon sırası; boşsa üretim bildiriminde tüketilir */
  readonly operationNo: number | null
  readonly qty: string
}

/** İzin: manufacturing.bom.read. Ürünün o tarihte geçerli reçetesi; önce varsayılan, sonra en yeni. Yoksa null. */
export const FindBom = defineQuery<{ readonly variantId: string; readonly date?: string }, BomDetailDto | null>('manufacturing.find-bom.v1')
/** İzin: manufacturing.bom.read. Miktar için gereken malzemeler; fantom reçeteler açılır. */
export const ExplodeBom = defineQuery<
  { readonly variantId: string; readonly qty: string; readonly date?: string },
  { readonly bomId: string; readonly materials: readonly MaterialNeedDto[] } | null
>('manufacturing.explode-bom.v1')

export type OperationStatus = 'pending' | 'ready' | 'in_progress' | 'paused' | 'done'

export interface WorkOrderMaterialDto {
  /** İş emri serbest bırakılmadan boştur (önizleme) */
  readonly id: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly uomCode: string
  readonly operationNo: number | null
  readonly required: string
  readonly reserved: string
  readonly consumed: string
  /** Rezerve edilemeyen miktar; stok tutulmayan malzemede sıfır */
  readonly missing: string
  /** Fasona sevk emrinde ve fasoncuda duran */
  readonly shipping: string
  readonly atVendor: string
}
export interface WorkOrderOperationDto {
  readonly id: string
  readonly sequence: number
  readonly name: string
  readonly workcenterId: string
  readonly workcenterName: string
  /** Arızalı ya da bakımda olan iş merkezi */
  readonly workcenterStopped: boolean
  readonly qualityCheck: boolean
  readonly status: OperationStatus
  readonly standardMinutes: string
  readonly actualMinutes: string
  readonly qtyDone: string
  readonly qtyScrap: string
  /** Atölye ekranında kartıyla tanınan operatör; yoksa boş */
  readonly operatorName: string
  /** Fason değilse null */
  readonly subcontract: { readonly sent: boolean; readonly serviceOrderNo: string } | null
}
export interface WorkOrderReportEntryDto {
  readonly date: string
  readonly qty: string
  readonly scrap: string
  readonly lotNo: string
  readonly transferNo: string
  readonly note: string
}
export interface WorkOrderCostDto {
  /** Birim standart maliyet; iş emri serbest bırakılırken hesaplanır */
  readonly standardUnitCost: string
  readonly materialCost: string
  readonly operationCost: string
  readonly overheadCost: string
  readonly subcontractCost: string
  readonly totalCost: string
  /** Üretilen miktar yoksa null */
  readonly actualUnitCost: string | null
  /** İş emri kapandı: tutarlar kesin */
  readonly final: boolean
}
export interface WorkOrderProductionDto {
  /** Mamulün adı; ürünü görme izni yoksa boş */
  readonly productName: string
  readonly uomCode: string
  readonly tracking: 'none' | 'lot' | 'serial'
  readonly consumption: 'backflush' | 'manual'
  /** Planlanan iş emrinde reçeteden hesaplanan ihtiyaç */
  readonly preview: boolean
  readonly materials: readonly WorkOrderMaterialDto[]
  readonly operations: readonly WorkOrderOperationDto[]
  readonly reports: readonly WorkOrderReportEntryDto[]
  /** `manufacturing.cost.read` izni yoksa null */
  readonly cost: WorkOrderCostDto | null
}
/** İzin: manufacturing.work-order.read */
export const GetWorkOrderProduction = defineQuery<{ readonly id: string }, WorkOrderProductionDto>('manufacturing.get-work-order-production.v1')

export interface WorkcenterLoadDto {
  readonly id: string
  readonly name: string
  readonly status: string
  /** Açık operasyonların kalan standart süresi (saat, ölçek 2) */
  readonly hours: string
  /** Günlük kapasiteye oranı (gün, ölçek 1); kapasite sıfırsa null */
  readonly days: string | null
}
export interface ProductionOverviewDto {
  readonly today: readonly WorkOrderDto[]
  readonly late: readonly WorkOrderDto[]
  readonly missing: readonly WorkOrderDto[]
  readonly load: readonly WorkcenterLoadDto[]
}
/** İzin: manufacturing.work-order.read. Çalışma alanı: bugünkü, geciken ve eksik malzemeli iş emirleri, iş merkezi doluluğu. */
export const GetProductionOverview = defineQuery<Record<string, never>, ProductionOverviewDto>('manufacturing.get-production-overview.v1')

interface WorkOrderRef {
  readonly id: string
  /** İş emrinin sürümü */
  readonly version: number
}
/** Atölye ekranında kartıyla tanınan operatör (ADR-0018); boşsa işi yapan, oturumdaki kullanıcıdır */
interface ByOperator {
  readonly operatorId?: string
}
type OperationRef = WorkOrderRef & ByOperator & { readonly operationId: string }

/** İzin: manufacturing.shopfloor.operate. İlk operasyon iş emrini üretime alır. */
export const StartOperation = defineCommand<OperationRef, WorkOrderDto>('manufacturing.start-operation.v1')
/** İzin: manufacturing.shopfloor.operate */
export const PauseOperation = defineCommand<OperationRef, WorkOrderDto>('manufacturing.pause-operation.v1')
/** İzin: manufacturing.shopfloor.operate. Miktar boşsa planlanan miktar; otomatik tüketimde operasyonun malzemesi düşülür. */
export const FinishOperation = defineCommand<OperationRef & { readonly qtyDone?: string; readonly qtyScrap?: string }, WorkOrderDto>(
  'manufacturing.finish-operation.v1'
)

export interface ConsumeWorkOrderMaterialsInput extends WorkOrderRef {
  readonly lines: ReadonlyArray<{
    /** İş emrinin malzemesi; yerine geçen ya da ek malzemede verilmez */
    readonly materialId?: string
    readonly variantId?: string
    readonly qty: string
  }>
  /** İhtiyacı aşan ya da reçetede olmayan malzemede zorunlu */
  readonly reason?: string
}
/** İzin: manufacturing.shopfloor.operate. Malzemeyi elle tüketir. */
export const ConsumeWorkOrderMaterials = defineCommand<ConsumeWorkOrderMaterialsInput, WorkOrderDto>('manufacturing.consume-work-order-materials.v1')

export interface ReportProductionInput extends WorkOrderRef, ByOperator {
  readonly qty: string
  readonly scrap?: string
  /** Boşsa bugün */
  readonly date?: string
  /** Lot takipli mamulde boşsa iş emrinin lotu, o da boşsa iş emri numarası */
  readonly lotNo?: string
  /** Seri takipli mamulde her adet için bir numara */
  readonly serials?: readonly string[]
  readonly note?: string
}
/** İzin: manufacturing.shopfloor.operate. Mamulü stoka alır; planlanan miktara ulaşan iş emri kapanır. */
export const ReportProduction = defineCommand<ReportProductionInput, WorkOrderDto>('manufacturing.report-production.v1')
/** İzin: manufacturing.shopfloor.operate. Eksik kalan malzemeyi yeniden rezerve etmeyi dener. */
export const ReserveWorkOrderMaterials = defineCommand<WorkOrderRef, WorkOrderDto>('manufacturing.reserve-work-order-materials.v1')
