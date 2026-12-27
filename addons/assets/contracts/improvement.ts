/** Değer artışları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface ImprovementDto {
  readonly id: string
  readonly number: string
  readonly assetId: string
  readonly happenedOn: string
  readonly amount: string
  readonly extraLifeMonths: number | null
  readonly description: string
  readonly vendorBillId: string | null
  readonly notes: string
  readonly status: ImprovementStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ImprovementInput {
  readonly assetId: string
  readonly happenedOn: string
  readonly amount: string
  readonly extraLifeMonths?: number
  readonly description: string
  readonly vendorBillId?: string
  readonly notes?: string
}

/** İzin: assets.improvement.read */
export const ListImprovements = defineQuery<Record<string, never>, ImprovementDto[]>('assets.list-improvements.v1')
/** İzin: assets.improvement.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageImprovements = defineQuery<{ readonly grid: PageRequest }, PageResult<ImprovementDto>>('assets.page-improvements.v1')
/** İzin: assets.improvement.read */
export const GetImprovement = defineQuery<{ readonly id: string }, ImprovementDto>('assets.get-improvement.v1')
/** İzin: assets.improvement.create */
export const CreateImprovement = defineCommand<ImprovementInput, ImprovementDto>('assets.create-improvement.v1')
/** İzin: assets.improvement.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateImprovement = defineCommand<
  ImprovementInput & { readonly id: string; readonly version: number },
  ImprovementDto
>('assets.update-improvement.v1')
/** İzin: assets.improvement.delete */
export const DeleteImprovement = defineCommand<{ readonly id: string }, void>('assets.delete-improvement.v1')

export type ImprovementStatus = 'draft' | 'done'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ImprovementMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'done', label: 'Tamamlandı', tone: 'success' },
  ],
  transitions: [
    { id: 'complete', label: 'Değere ekle', from: ['draft'], to: 'done', group: 'Süreç' },
  ],
} as const satisfies {
  initial: ImprovementStatus
  states: ReadonlyArray<{ id: ImprovementStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ImprovementStatus[]; to: ImprovementStatus; group: string }>
})

/** İzin: assets.improvement.complete. Değere ekle: draft → done */
export const CompleteImprovement = defineCommand<{ readonly id: string; readonly version: number }, ImprovementDto>(
  'assets.complete-improvement.v1'
)
/** İzin: assets.improvement.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListImprovementLinkChoices = defineQuery<
  { readonly source: 'financeVendorBill' },
  Array<{ readonly value: string; readonly label: string }>
>('assets.list-improvement-link-choices.v1')
export interface ImprovementTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: assets.improvement.read. Kaydın geçmişi, en yeni önce. */
export const GetImprovementTimeline = defineQuery<{ readonly id: string }, ImprovementTimelineItem[]>('assets.get-improvement-timeline.v1')
