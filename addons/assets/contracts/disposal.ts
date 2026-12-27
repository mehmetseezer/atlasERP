/** Elden çıkarmalar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult, type StateTone } from '@atlas/sdk'

/** Tür seçenekleri */
export const DisposalKindOptions = translated([
  { value: 'sale', label: 'Satış' },
  { value: 'scrap', label: 'Hurdaya ayırma' },
  { value: 'loss', label: 'Kayıp' },
] as const)
export type DisposalKind = (typeof DisposalKindOptions)[number]['value']

export interface DisposalDto {
  readonly id: string
  readonly number: string
  readonly assetId: string
  readonly kind: DisposalKind
  readonly disposedOn: string
  readonly saleAmount: string | null
  readonly buyerId: string
  readonly saleTaxId: string
  readonly invoiceId: string | null
  readonly cost: string | null
  readonly accumulated: string | null
  readonly notes: string
  readonly status: DisposalStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DisposalInput {
  readonly assetId: string
  readonly kind: DisposalKind
  readonly disposedOn: string
  readonly saleAmount?: string
  readonly buyerId?: string
  readonly saleTaxId?: string
  readonly notes?: string
}

/** İzin: assets.disposal.read */
export const ListDisposals = defineQuery<Record<string, never>, DisposalDto[]>('assets.list-disposals.v1')
/** İzin: assets.disposal.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageDisposals = defineQuery<{ readonly grid: PageRequest }, PageResult<DisposalDto>>('assets.page-disposals.v1')
/** İzin: assets.disposal.read */
export const GetDisposal = defineQuery<{ readonly id: string }, DisposalDto>('assets.get-disposal.v1')
/** İzin: assets.disposal.create */
export const CreateDisposal = defineCommand<DisposalInput, DisposalDto>('assets.create-disposal.v1')
/** İzin: assets.disposal.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateDisposal = defineCommand<
  DisposalInput & { readonly id: string; readonly version: number },
  DisposalDto
>('assets.update-disposal.v1')
/** İzin: assets.disposal.delete */
export const DeleteDisposal = defineCommand<{ readonly id: string }, void>('assets.delete-disposal.v1')

/** İzin: assets.disposal.read. Satış faturasının alıcı ve vergi seçenekleri; finansı görme izni yoksa boştur. */
export const GetDisposalLookups = defineQuery<
  Record<string, never>,
  { readonly buyers: ReadonlyArray<{ value: string; label: string }>; readonly taxes: ReadonlyArray<{ value: string; label: string }> }
>('assets.get-disposal-lookups.v1')

export type DisposalStatus = 'draft' | 'done'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const DisposalMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'done', label: 'Tamamlandı', tone: 'success' },
  ],
  transitions: [
    { id: 'complete', label: 'Elden çıkar', from: ['draft'], to: 'done', group: 'Süreç' },
  ],
} as const satisfies {
  initial: DisposalStatus
  states: ReadonlyArray<{ id: DisposalStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly DisposalStatus[]; to: DisposalStatus; group: string }>
})

/** İzin: assets.disposal.complete. Elden çıkar: draft → done */
export const CompleteDisposal = defineCommand<{ readonly id: string; readonly version: number }, DisposalDto>(
  'assets.complete-disposal.v1'
)
/** İzin: assets.disposal.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListDisposalLinkChoices = defineQuery<
  { readonly source: 'financeInvoice' },
  Array<{ readonly value: string; readonly label: string }>
>('assets.list-disposal-link-choices.v1')
export interface DisposalTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: assets.disposal.read. Kaydın geçmişi, en yeni önce. */
export const GetDisposalTimeline = defineQuery<{ readonly id: string }, DisposalTimelineItem[]>('assets.get-disposal-timeline.v1')
