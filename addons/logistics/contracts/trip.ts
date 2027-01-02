/** Seferler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'
import type { TripLineDto, TripLineInput } from './trip-line.ts'

/** Araç seçenekleri */
export const TripSourceOptions = translated([
  { value: 'own', label: 'Kendi aracımız' },
  { value: 'carrier', label: 'Piyasadan araç' },
] as const)
export type TripSource = (typeof TripSourceOptions)[number]['value']

export interface TripDto {
  readonly id: string
  readonly number: string
  readonly source: TripSource
  readonly vehicleId: string | null
  readonly driverId: string | null
  readonly carrierId: string | null
  readonly purchaseAmount: string | null
  readonly carrierVehicleId: string | null
  readonly carrierDriverId: string | null
  readonly departsOn: string
  readonly returnsOn: string | null
  readonly managerId: string
  readonly plate: string
  readonly revenue: string | null
  readonly cost: string | null
  readonly profit: string | null
  readonly departedOn: string | null
  readonly completedOn: string | null
  readonly billId: string | null
  /** Nakliyecinin fatura numarası */
  readonly billNo: string
  /** Kesinleşen fatura tutarı (iadeler düşülmüş, KDV hariç TL); kesinleşmediyse null */
  readonly billedAmount: string | null
  /** Nakliyeciden gelen fatura elle bağlandı */
  readonly billLinked: boolean
  readonly token: string
  /** Şoförün paylaştığı son konum; paylaşmadıysa ya da sefer kapandıysa null */
  readonly position: { readonly lat: string; readonly lng: string; readonly at: string } | null
  /** Tehlikeli madde seferinin U-ETDS bildirim numarası */
  readonly uetdsNo: string
  readonly cancelReason: string
  readonly notes: string
  readonly status: TripStatus
  /** Giderler */
  readonly amountTotal: string
  /** Giderlerin nakliyecinin faturasına eklenecek kısmı (bekleme, hamaliye) */
  readonly carrierExtra: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TripInput {
  readonly source: TripSource
  readonly vehicleId?: string
  readonly driverId?: string
  readonly carrierId?: string
  readonly purchaseAmount?: string
  readonly carrierVehicleId?: string
  readonly carrierDriverId?: string
  readonly departsOn: string
  readonly returnsOn?: string
  readonly managerId: string
  readonly notes?: string
}

/** Satırlarıyla birlikte kayıt */
export interface TripDetailDto extends TripDto {
  readonly lines: readonly TripLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface TripDocumentInput extends TripInput {
  readonly lines: readonly TripLineInput[]
}

/** İzin: logistics.trip.read */
export const ListTrips = defineQuery<Record<string, never>, TripDto[]>('logistics.list-trips.v1')
/** İzin: logistics.trip.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTrips = defineQuery<{ readonly grid: PageRequest }, PageResult<TripDto>>('logistics.page-trips.v1')
/** İzin: logistics.trip.read */
export const GetTrip = defineQuery<{ readonly id: string }, TripDetailDto>('logistics.get-trip.v1')
/** İzin: logistics.trip.create */
export const CreateTrip = defineCommand<TripDocumentInput, TripDetailDto>('logistics.create-trip.v1')
/** İzin: logistics.trip.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTrip = defineCommand<
  TripDocumentInput & { readonly id: string; readonly version: number },
  TripDetailDto
>('logistics.update-trip.v1')
/** İzin: logistics.trip.delete */
export const DeleteTrip = defineCommand<{ readonly id: string }, void>('logistics.delete-trip.v1')

export type TripStatus = 'planned' | 'on_road' | 'completed' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const TripMachine = translated({
  initial: 'planned',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['planned', 'on_road', 'completed'],
  states: [
    { id: 'planned', label: 'Hazırlanıyor', tone: 'info' },
    { id: 'on_road', label: 'Yolda', tone: 'warning' },
    { id: 'completed', label: 'Tamamlandı', tone: 'success' },
    { id: 'cancelled', label: 'İptal', tone: 'danger', aside: true },
  ],
  transitions: [
    { id: 'depart', label: 'Yola çıkar', from: ['planned'], to: 'on_road', group: 'Süreç', requireLines: false },
    { id: 'complete', label: 'Seferi tamamla', from: ['on_road'], to: 'completed', group: 'Süreç', requireLines: false },
    { id: 'cancel', label: 'İptal et', from: ['planned'], to: 'cancelled', group: 'Süreç', requireLines: false },
  ],
} as const satisfies {
  initial: TripStatus
  editable: readonly TripStatus[]
  states: ReadonlyArray<{ id: TripStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly TripStatus[]; to: TripStatus; group: string; requireLines: boolean }>
})

/** İzin: logistics.trip.depart. Yola çıkar: planned → on_road */
export const DepartTrip = defineCommand<{ readonly id: string; readonly version: number }, TripDetailDto>(
  'logistics.depart-trip.v1'
)

/** İzin: logistics.trip.complete. Seferi tamamla: on_road → completed */
export const CompleteTrip = defineCommand<{ readonly id: string; readonly version: number }, TripDetailDto>(
  'logistics.complete-trip.v1'
)

/** İzin: logistics.trip.cancel. İptal et: planned → cancelled */
export const CancelTrip = defineCommand<{ readonly id: string; readonly version: number; readonly cancelReason: string }, TripDetailDto>(
  'logistics.cancel-trip.v1'
)
/** İzin: logistics.trip.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTripLinkChoices = defineQuery<
  { readonly source: 'fleetVehicle' | 'fleetDriver' | 'baseUser' | 'financeVendorBill' },
  Array<{ readonly value: string; readonly label: string }>
>('logistics.list-trip-link-choices.v1')
/** Sefer ekranında başka modüllerin paneli. */
export const TripPanel = definePanelSlot<{ readonly tripId: string; readonly status: string }>(
  'logistics.trip-panel'
)
export interface TripTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: logistics.trip.read. Kaydın geçmişi, en yeni önce. */
export const GetTripTimeline = defineQuery<{ readonly id: string }, TripTimelineItem[]>('logistics.get-trip-timeline.v1')
