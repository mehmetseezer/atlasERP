/** Kıymet sayımları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface CountDto {
  readonly id: string
  readonly number: string
  readonly countedOn: string
  readonly locationId: string | null
  readonly counterUserId: string | null
  readonly notes: string
  readonly status: CountStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CountInput {
  readonly countedOn: string
  readonly locationId?: string
  readonly counterUserId?: string
  readonly notes?: string
}

/** İzin: assets.count.read */
export const ListCounts = defineQuery<Record<string, never>, CountDto[]>('assets.list-counts.v1')
/** İzin: assets.count.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCounts = defineQuery<{ readonly grid: PageRequest }, PageResult<CountDto>>('assets.page-counts.v1')
/** İzin: assets.count.read */
export const GetCount = defineQuery<{ readonly id: string }, CountDto>('assets.get-count.v1')
/** İzin: assets.count.create */
export const CreateCount = defineCommand<CountInput, CountDto>('assets.create-count.v1')
/** İzin: assets.count.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCount = defineCommand<
  CountInput & { readonly id: string; readonly version: number },
  CountDto
>('assets.update-count.v1')
/** İzin: assets.count.delete */
export const DeleteCount = defineCommand<{ readonly id: string }, void>('assets.delete-count.v1')

export type CountStatus = 'draft' | 'counting' | 'done' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const CountMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'counting', label: 'Sayılıyor', tone: 'info' },
    { id: 'done', label: 'Tamamlandı', tone: 'success' },
    { id: 'cancelled', label: 'İptal', tone: 'neutral', aside: true },
  ],
  transitions: [
    { id: 'start', label: 'Sayımı başlat', from: ['draft'], to: 'counting', group: 'Süreç' },
    { id: 'complete', label: 'Sayımı bitir', from: ['counting'], to: 'done', group: 'Süreç' },
    { id: 'cancel', label: 'İptal et', from: ['draft', 'counting'], to: 'cancelled', group: 'Süreç' },
  ],
} as const satisfies {
  initial: CountStatus
  states: ReadonlyArray<{ id: CountStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly CountStatus[]; to: CountStatus; group: string }>
})

/** İzin: assets.count.start. Sayımı başlat: draft → counting */
export const StartCount = defineCommand<{ readonly id: string; readonly version: number }, CountDto>(
  'assets.start-count.v1'
)

/** İzin: assets.count.complete. Sayımı bitir: counting → done */
export const CompleteCount = defineCommand<{ readonly id: string; readonly version: number }, CountDto>(
  'assets.complete-count.v1'
)

/** İzin: assets.count.cancel. İptal et: draft | counting → cancelled */
export const CancelCount = defineCommand<{ readonly id: string; readonly version: number }, CountDto>(
  'assets.cancel-count.v1'
)
/** İzin: assets.count.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListCountLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('assets.list-count-link-choices.v1')
export interface CountTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: assets.count.read. Kaydın geçmişi, en yeni önce. */
export const GetCountTimeline = defineQuery<{ readonly id: string }, CountTimelineItem[]>('assets.get-count-timeline.v1')
