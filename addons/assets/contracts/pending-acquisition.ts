/** Bekleyen edinimler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult, type StateTone } from '@atlas/sdk'

export interface PendingAcquisitionDto {
  readonly id: string
  readonly invoiceNo: string
  readonly invoiceDate: string
  readonly vendorBillId: string
  readonly invoiceLineId: string
  readonly description: string
  readonly qty: string
  readonly amount: string
  readonly assetId: string | null
  readonly status: PendingAcquisitionStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface PendingAcquisitionInput {
  readonly invoiceNo: string
  readonly invoiceDate: string
  readonly vendorBillId: string
  readonly invoiceLineId: string
  readonly description: string
  readonly qty: string
  /** Yerel para biriminde, KDV hariç */
  readonly amount: string
}

/** İzin: assets.pending-acquisition.read */
export const ListPendingAcquisitions = defineQuery<Record<string, never>, PendingAcquisitionDto[]>('assets.list-pending-acquisitions.v1')
/** İzin: assets.pending-acquisition.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePendingAcquisitions = defineQuery<{ readonly grid: PageRequest }, PageResult<PendingAcquisitionDto>>('assets.page-pending-acquisitions.v1')
/** İzin: assets.pending-acquisition.read */
export const GetPendingAcquisition = defineQuery<{ readonly id: string }, PendingAcquisitionDto>('assets.get-pending-acquisition.v1')
/** Yalnızca olay tüketicisi çalıştırır: edinim alış faturasından düşer, elle açılmaz. */
export const CreatePendingAcquisition = defineCommand<PendingAcquisitionInput, PendingAcquisitionDto>('assets.create-pending-acquisition.v1')
/** Yalnızca olay tüketicisi çalıştırır: iptal edilen faturanın bekleyen edinimleri kapanır, kartı açılmışsa karta uyarı düşer. */
export const CancelInvoiceAcquisitions = defineCommand<{ readonly vendorBillId: string; readonly invoiceNo: string }, void>('assets.cancel-invoice-acquisitions.v1')

export type PendingAcquisitionStatus = 'pending' | 'carded' | 'ignored'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const PendingAcquisitionMachine = translated({
  initial: 'pending',
  states: [
    { id: 'pending', label: 'Bekliyor', tone: 'warning' },
    { id: 'carded', label: 'Karta dönüştürüldü', tone: 'success' },
    { id: 'ignored', label: 'Yok sayıldı', aside: true },
  ],
  transitions: [
    { id: 'card', label: 'Karta dönüştür', from: ['pending'], to: 'carded', group: 'Süreç' },
    { id: 'ignore', label: 'Yok say', from: ['pending'], to: 'ignored', group: 'Süreç' },
    { id: 'restore', label: 'Geri al', from: ['ignored'], to: 'pending', group: 'Süreç' },
  ],
} as const satisfies {
  initial: PendingAcquisitionStatus
  states: ReadonlyArray<{ id: PendingAcquisitionStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly PendingAcquisitionStatus[]; to: PendingAcquisitionStatus; group: string }>
})

export interface CardPendingAcquisitionInput {
  readonly id: string
  readonly version: number
  /** Verilirse tutar bu taslak karta eklenir; verilmezse yeni kart açılır */
  readonly assetId?: string
  readonly classId?: string
  readonly code?: string
  readonly name?: string
  /** Tutarın bölüneceği yeni kart sayısı; birden çoksa kodlar KOD-1, KOD-2… olur */
  readonly count?: number
}
/** İzin: assets.pending-acquisition.card. Karta dönüştür, birleştir ya da böl: pending → carded */
export const CardPendingAcquisition = defineCommand<CardPendingAcquisitionInput, PendingAcquisitionDto>(
  'assets.card-pending-acquisition.v1'
)

/** İzin: assets.pending-acquisition.ignore. Yok say: pending → ignored */
export const IgnorePendingAcquisition = defineCommand<{ readonly id: string; readonly version: number }, PendingAcquisitionDto>(
  'assets.ignore-pending-acquisition.v1'
)

/** İzin: assets.pending-acquisition.restore. Geri al: ignored → pending */
export const RestorePendingAcquisition = defineCommand<{ readonly id: string; readonly version: number }, PendingAcquisitionDto>(
  'assets.restore-pending-acquisition.v1'
)
/** İzin: assets.pending-acquisition.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListPendingAcquisitionLinkChoices = defineQuery<
  { readonly source: 'financeVendorBill' },
  Array<{ readonly value: string; readonly label: string }>
>('assets.list-pending-acquisition-link-choices.v1')
/** İzin: assets.pending-acquisition.read. Doğrudan gider yazma sınırı (Sabit kıymet ayarları). */
export const GetPendingAcquisitionLimit = defineQuery<Record<string, never>, { readonly directExpenseLimit: string }>(
  'assets.get-pending-acquisition-limit.v1'
)
export interface PendingAcquisitionTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: assets.pending-acquisition.read. Kaydın geçmişi, en yeni önce. */
export const GetPendingAcquisitionTimeline = defineQuery<{ readonly id: string }, PendingAcquisitionTimelineItem[]>('assets.get-pending-acquisition-timeline.v1')
