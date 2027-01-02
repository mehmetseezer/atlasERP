/** Nakliyenin elle yazılan sorgu ve komutları: araç atama, sefer denetimi, faturalar, şoför bağlantısı ve çalışma alanı. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { TripDetailDto, TripStatus } from './trip.ts'
import type { DeliveryResult, OrderStatus, OrderStopKind } from './order.ts'

export interface Choice {
  readonly value: string
  readonly label: string
}

export interface PlanChoicesDto {
  /** Kullanımdaki araçlarımız; muayenesi, sigortası ya da başka seferi etikette yazar */
  readonly vehicles: readonly Choice[]
  readonly drivers: readonly Choice[]
  readonly carriers: readonly Choice[]
  readonly carrierDrivers: readonly Choice[]
  /** Hazırlanan seferler */
  readonly trips: readonly Choice[]
}
/** İzin: logistics.order.plan */
export const GetPlanChoices = defineQuery<{ readonly orderId: string }, PlanChoicesDto>('logistics.get-plan-choices.v1')

export interface TripCheckDto {
  readonly label: string
  readonly state: 'ok' | 'soon' | 'warn' | 'missing' | 'expired' | 'unknown'
  readonly detail: string
  /** Belge takibinden gelen satırda belgenin sahibi ve türü */
  readonly document?: { readonly owner: string; readonly ownerId: string; readonly type: string }
}
/** İzin: logistics.trip.read. Aracın, şoförün ve nakliyecinin eksik ya da süresi dolmuş bilgileri. */
export const GetTripChecks = defineQuery<{ readonly id: string }, readonly TripCheckDto[]>('logistics.get-trip-checks.v1')

export interface TripRouteDto {
  /** Yükleme, ara durak ve teslim noktaları gidiş sırasıyla */
  readonly points: ReadonlyArray<{
    readonly kind: OrderStopKind
    readonly place: string
    readonly address: string
    readonly contact: string
    readonly on: string | null
    readonly time: string
    readonly orderNumber: string
  }>
  /** Google Haritalar yol tarifi; uzun rotada birden çok bölüm */
  readonly mapUrls: readonly string[]
  /** Ekrana gömülen harita; anahtar girilmemişse boş */
  readonly embedUrl: string
}
/** İzin: logistics.trip.read */
export const GetTripRoute = defineQuery<{ readonly id: string }, TripRouteDto>('logistics.get-trip-route.v1')

/** İzin: logistics.trip.bill ve finance.vendor-bill.create. Nakliyeciyle anlaşılan tutardan satıcı faturası taslağı. */
export const CreateTripBill = defineCommand<{ readonly id: string; readonly version: number }, { readonly billId: string }>('logistics.create-trip-bill.v1')
/** İzin: logistics.trip.update. Şoför bağlantısını yeniler; önceki adres çalışmaz. */
export const RenewTripLink = defineCommand<{ readonly id: string }, TripDetailDto>('logistics.renew-trip-link.v1')

/** Şoförün bağlantıdan gördüğü sefer. Satış ve alış tutarı, müşteri adı yoktur. */
export interface DriverPageDto {
  readonly id: string
  readonly number: string
  readonly status: TripStatus
  readonly external: boolean
  readonly plate: string
  readonly driverName: string
  readonly departsOn: string
  /** Son konum paylaşımının anı; paylaşılmadıysa null */
  readonly positionAt: string | null
  readonly route: TripRouteDto
  readonly orders: ReadonlyArray<{
    readonly id: string
    readonly number: string
    readonly status: OrderStatus
    readonly load: string
    readonly loadAt: string
    readonly loadContact: string
    readonly unload: string
    readonly unloadAt: string
    readonly receiver: string
    readonly receiverPhone: string
    readonly cargo: string
    /** Ara duraklar, listedeki sırasıyla */
    readonly stops: ReadonlyArray<{ readonly kind: 'load' | 'unload'; readonly place: string; readonly done: boolean }>
  }>
}
/** İzin: logistics.trip.read */
export const GetDriverPage = defineQuery<{ readonly id: string }, DriverPageDto>('logistics.get-driver-page.v1')

export interface DriverReport {
  readonly tripId: string
  readonly action: 'details' | 'depart' | 'load' | 'stop' | 'deliver' | 'problem' | 'position'
  /** load, stop, deliver */
  readonly orderId?: string
  /** stop: durağın sırası, 0'dan */
  readonly stop?: number
  /** stop, deliver; varsayılan tam teslim */
  readonly result?: DeliveryResult
  readonly deliveredTo?: string
  /** details */
  readonly plate?: string
  readonly trailerPlate?: string
  readonly driverName?: string
  readonly driverPhone?: string
  readonly nationalId?: string
  /** position: ondalık derece */
  readonly lat?: string
  readonly lng?: string
  /** problem; stop ve deliver'da sonuç tam değilse */
  readonly note?: string
}
/** İzin: logistics.trip.update. Yalnızca şoför bağlantısı çalıştırır; sorumlulara bildirim gider. */
export const ReportFromDriver = defineCommand<DriverReport, void>('logistics.report-from-driver.v1')

export interface OverviewRowDto {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly date: string | null
}
export interface LogisticsOverviewDto {
  /** Kaydı görme izni yoksa null */
  readonly waiting: readonly OverviewRowDto[] | null
  readonly late: readonly OverviewRowDto[] | null
  /** Eksik, hasarlı ya da kabul edilmeyen teslimi olan, faturalanmamış işler */
  readonly problems: readonly OverviewRowDto[] | null
  readonly toInvoice: readonly OverviewRowDto[] | null
  /** Yalnızca irsaliye şartı açıkken */
  readonly missingPod: readonly OverviewRowDto[] | null
  readonly onRoad: readonly OverviewRowDto[] | null
  readonly toBill: readonly OverviewRowDto[] | null
  readonly documents: readonly OverviewRowDto[] | null
  /** Kapanmamış hasar kayıtları */
  readonly claims: readonly OverviewRowDto[] | null
  /** Yola çıkmış, U-ETDS bildirimi yazılmamış tehlikeli madde seferleri */
  readonly uetds: readonly OverviewRowDto[] | null
  /** Çıkışı bu ay olan seferlerin kârı, TL */
  readonly profitThisMonth: string | null
}
/** İzin: logistics.workspace.read */
export const GetLogisticsOverview = defineQuery<Record<string, never>, LogisticsOverviewDto>('logistics.get-overview.v1')
