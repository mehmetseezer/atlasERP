/** Muayenenin ölçüm sayfası (Modül Kitapçığı 28, `quality_inspection_results`) ve karantina komutları. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { InspectionDto } from './inspection.ts'
import type { NcrDto } from './ncr.ts'
import type { PlanLineKind } from './plan-line.ts'

export interface MeasurementDto {
  readonly value: string
  readonly passed: boolean
  readonly note: string
}

export interface CharacteristicDto {
  readonly id: string
  readonly name: string
  readonly kind: PlanLineKind
  readonly unit: string
  readonly nominal: string | null
  readonly lowerLimit: string | null
  readonly upperLimit: string | null
  /** Seçim türünde seçenekler */
  readonly options: readonly string[]
  readonly accepted: readonly string[]
  readonly critical: boolean
  readonly instrumentId: string | null
}

export interface InspectionSheetDto {
  readonly characteristics: readonly CharacteristicDto[]
  /** İstenen sayfanın numuneleri; `cells` özelliklerle aynı sıradadır */
  readonly samples: ReadonlyArray<{ readonly no: number; readonly cells: ReadonlyArray<MeasurementDto | null> }>
  readonly page: number
  readonly pages: number
  readonly sampleSize: number
  readonly acceptNumber: number
  readonly missing: number
  /** Uygun olmayan numune sayısı */
  readonly defects: number
  readonly criticalDefects: number
}

export interface ResultInput {
  readonly characteristicId: string
  readonly sampleNo: number
  /** Boş değer kayıtlı sonucu siler. Evet/hayır türünde `yes` ya da `no` */
  readonly value: string
  readonly note?: string
}

/** İzin: quality.inspection.read. Sayfada 25 numune. */
export const GetInspectionSheet = defineQuery<{ readonly id: string; readonly page?: number }, InspectionSheetDto>('quality.get-inspection-sheet.v1')
/** İzin: quality.inspection.update. Yalnızca süren muayenede; kalibrasyon tarihi geçmiş alet seçilemez (iş kuralı 9). */
export const SaveInspectionResults = defineCommand<
  {
    readonly id: string
    readonly results: readonly ResultInput[]
    readonly instruments?: ReadonlyArray<{ readonly characteristicId: string; readonly instrumentId?: string }>
  },
  { readonly saved: number }
>('quality.save-inspection-results.v1')
/** İzin: quality.inspection.update. Girilmemiş evet/hayır sonuçlarını uygun işaretler; ölçüm ve seçimler elle girilir. */
export const FillInspectionResults = defineCommand<{ readonly id: string }, { readonly saved: number }>('quality.fill-inspection-results.v1')
/** İzin: quality.inspection.update. Muayenedeki partiyi depodan karantinaya alır (stock kuruluysa). */
export const HoldInspection = defineCommand<{ readonly id: string }, InspectionDto>('quality.hold-inspection.v1')
/** İzin: quality.ncr.disposition. Uygun olmayan malı depodan karantinaya alır (stock kuruluysa). */
export const HoldNcr = defineCommand<{ readonly id: string; readonly warehouseId?: string }, NcrDto>('quality.hold-ncr.v1')
/** İzin: quality.capa.create ve quality.ncr.update. Uygunsuzluktan DÖF açar ve bağlar. */
export const OpenNcrCapa = defineCommand<{ readonly id: string }, { readonly capaId: string }>('quality.open-ncr-capa.v1')

export interface SourceInspectionDto {
  readonly id: string
  readonly number: string
  readonly status: InspectionDto['status']
  readonly variantId: string
  readonly lotNo: string
  readonly qtyReceived: string
  readonly qtyAccepted: string | null
  readonly qtyRejected: string | null
  readonly held: boolean
}
/** İzin: quality.inspection.read. Kaynak belgenin (`stock.transfer`, `manufacturing.work-order`) muayeneleri. */
export const GetInspectionStatusBySource = defineQuery<{ readonly sourceType: string; readonly sourceId: string }, SourceInspectionDto[]>('quality.get-inspection-status-by-source.v1')

/** Başka modüllerin seçim listeleri; `installed: false` ise o modül kurulu değildir ve alan gösterilmez. */
export type OutsideSource = 'warehouse' | 'workcenter'
export interface OutsideChoicesDto {
  readonly installed: boolean
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
}
/** İzin: quality.workspace.read */
export const ListOutsideChoices = defineQuery<{ readonly source: OutsideSource }, OutsideChoicesDto>('quality.list-outside-choices.v1')

/** İzin: quality.inspection.read. Muayene belgesinin anteti. */
export const GetInspectionLetterhead = defineQuery<
  Record<string, never>,
  { readonly name: string; readonly address: string; readonly logoUrl: string; readonly facts: ReadonlyArray<{ readonly label: string; readonly value: string }> }
>('quality.get-inspection-letterhead.v1')

export interface SupplierQualityDto {
  readonly supplierId: string
  readonly inspections: number
  readonly qtyInspected: string
  readonly qtyRejected: string
  /** Yüzde, iki ondalık */
  readonly rejectRate: string
  /** Milyonda ret */
  readonly ppm: number
}
/** İzin: quality.inspection.report. Karar tarihine göre giriş muayeneleri; red oranı yüksek olan önce. */
export const RunSupplierQuality = defineQuery<{ readonly from: string; readonly to: string }, SupplierQualityDto[]>('quality.run-supplier-quality.v1')
