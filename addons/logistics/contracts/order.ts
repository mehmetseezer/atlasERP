/** Taşıma işleri sözleşmeleri (üreten: atlas make:entity). */
import type { OrderCharge } from './order-charge.ts'
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

/** Yükleme şekli seçenekleri */
export const OrderLoadTypeOptions = translated([
  { value: 'full', label: 'Komple' },
  { value: 'partial', label: 'Parsiyel' },
] as const)
export type OrderLoadType = (typeof OrderLoadTypeOptions)[number]['value']

/** İstenen araç seçenekleri */
export const OrderBodyOptions = translated([
  { value: 'van', label: 'Panelvan' },
  { value: 'pickup', label: 'Kamyonet' },
  { value: 'truck', label: 'Kamyon (6, 10 teker)' },
  { value: 'long_truck', label: 'Kırkayak' },
  { value: 'semi', label: 'Tır (çekici ve dorse)' },
  { value: 'lowbed', label: 'Lowbed' },
  { value: 'other', label: 'Diğer' },
] as const)
export type OrderBody = (typeof OrderBodyOptions)[number]['value']

/** İstenen kasa seçenekleri */
export const OrderBoxOptions = translated([
  { value: 'closed', label: 'Kapalı kasa' },
  { value: 'curtain', label: 'Tenteli' },
  { value: 'open', label: 'Açık kasa' },
  { value: 'reefer', label: 'Frigorifik' },
  { value: 'tipper', label: 'Damperli' },
  { value: 'tanker', label: 'Tanker' },
] as const)
export type OrderBox = (typeof OrderBoxOptions)[number]['value']

/** Teslimin sonucu */
export const DeliveryResultOptions = translated([
  { value: 'ok', label: 'Tam teslim' },
  { value: 'short', label: 'Eksik' },
  { value: 'damaged', label: 'Hasarlı' },
  { value: 'rejected', label: 'Kabul edilmedi' },
] as const)
export type DeliveryResult = (typeof DeliveryResultOptions)[number]['value']
export type OrderLegKind = 'collect' | 'main' | 'return'

/** Ara durakta yapılan iş */
export const OrderStopKindOptions = translated([
  { value: 'unload', label: 'İndir' },
  { value: 'load', label: 'Yükle' },
] as const)
export type OrderStopKind = (typeof OrderStopKindOptions)[number]['value']
/** Yükleme ile teslim arasında uğranan yer; listedeki sıra gidiş sırasıdır */
export interface OrderStopDto {
  readonly kind: OrderStopKind
  readonly place: string
  readonly address: string
  readonly contact: string
  /** Durak tamamlandıysa günü, sonucu, teslim alan ve açıklama */
  readonly doneOn?: string
  readonly result?: DeliveryResult
  readonly deliveredTo?: string
  readonly note?: string
}
export interface OrderStopInput {
  readonly kind: OrderStopKind
  readonly place: string
  readonly address?: string
  readonly contact?: string
}

/** Yük kendi depomuza giriyor ya da oradan çıkıyorsa yönü */
export const OrderDepotOptions = translated([
  { value: 'in', label: 'Depomuza giriyor' },
  { value: 'out', label: 'Depomuzdan çıkıyor' },
] as const)
export type OrderDepot = (typeof OrderDepotOptions)[number]['value']
/** Depodaki malın sahibi */
export const OrderGoodsOwnerOptions = translated([
  { value: 'customer', label: 'Müşterinin malı' },
  { value: 'own', label: 'Kendi malımız' },
] as const)
export type OrderGoodsOwner = (typeof OrderGoodsOwnerOptions)[number]['value']
export interface OrderGoodsLine {
  readonly variantId: string
  /** Stok biriminde, en çok 3 ondalık */
  readonly qty: string
}

export interface OrderDto {
  readonly id: string
  readonly number: string
  readonly customerId: string
  readonly customerRef: string
  readonly saleAmount: string | null
  /** Müşteriye yansıtılan ek ücretler; yalnızca ana işte ya da tek parça işte */
  readonly charges: readonly OrderCharge[]
  readonly chargesTotal: string
  readonly ownerId: string
  readonly loadPlace: string
  readonly loadAddress: string
  readonly loadOn: string
  readonly loadTime: string
  readonly loadContact: string
  readonly stops: readonly OrderStopDto[]
  readonly unloadPlace: string
  readonly unloadAddress: string
  readonly unloadOn: string | null
  readonly unloadTime: string
  readonly receiver: string
  readonly receiverPhone: string
  readonly loadType: OrderLoadType
  readonly cargo: string
  readonly weightKg: string | null
  readonly pallets: number | null
  readonly body: OrderBody | null
  readonly box: OrderBox | null
  /** Tehlikeli maddenin UN numarası; değilse boş */
  readonly unNo: string
  /** Müşteri takip bağlantısının anahtarı; kapalıysa boş */
  readonly trackingToken: string
  /** Ayaksa ana iş */
  readonly parentId: string | null
  readonly legNo: number
  readonly legKind: OrderLegKind | null
  /** Ayaklara bölündüyse araç, yola çıkış ve teslim ayaklardan yürür */
  readonly hasLegs: boolean
  readonly depot: OrderDepot | null
  readonly warehouseId: string | null
  readonly goodsOwner: OrderGoodsOwner
  readonly goods: readonly OrderGoodsLine[]
  /** Araç atanınca stok modülünde açılan mal kabul ya da sevk emri */
  readonly depotTransferId: string | null
  readonly depotTransferNo: string
  readonly tripId: string | null
  readonly cost: string | null
  readonly profit: string | null
  readonly deliveredOn: string | null
  readonly deliveredTo: string
  /** Teslim edilmediyse null */
  readonly deliveryResult: DeliveryResult | null
  readonly deliveryNote: string
  /** İmzalı irsaliyenin döndüğü gün */
  readonly podOn: string | null
  readonly invoiceId: string | null
  readonly cancelReason: string
  readonly notes: string
  readonly status: OrderStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface OrderInput {
  readonly customerId: string
  readonly customerRef?: string
  readonly saleAmount?: string
  readonly ownerId: string
  readonly loadPlace: string
  readonly loadAddress?: string
  readonly loadOn: string
  readonly loadTime?: string
  readonly loadContact?: string
  readonly stops?: readonly OrderStopInput[]
  readonly unloadPlace: string
  readonly unloadAddress?: string
  readonly unloadOn?: string
  readonly unloadTime?: string
  readonly receiver?: string
  readonly receiverPhone?: string
  readonly loadType: OrderLoadType
  readonly cargo: string
  readonly weightKg?: string
  readonly pallets?: number
  readonly body?: OrderBody
  readonly box?: OrderBox
  /** Dört hane; yazılırsa yük tehlikeli maddedir */
  readonly unNo?: string
  readonly depot?: OrderDepot
  /** `depot` varsa zorunlu */
  readonly warehouseId?: string
  /** Varsayılan `customer` */
  readonly goodsOwner?: OrderGoodsOwner
  /** `depot` varsa en az bir satır */
  readonly goods?: readonly OrderGoodsLine[]
  readonly notes?: string
}

/** Taşıma işine araç verme: yeni sefer açılır ya da iş, hazırlanan bir sefere eklenir (parsiyel). */
export interface PlanOrderInput {
  readonly id: string
  readonly version: number
  readonly mode: 'own' | 'carrier' | 'trip'
  readonly tripId?: string
  readonly vehicleId?: string
  readonly driverId?: string
  readonly carrierId?: string
  readonly purchaseAmount?: string
  /** Kayıtlı değilse nakliyecinin aracı olarak açılır */
  readonly plate?: string
  readonly carrierDriverId?: string
}

/** İzin: logistics.order.read */
export const ListOrders = defineQuery<Record<string, never>, OrderDto[]>('logistics.list-orders.v1')
/** İzin: logistics.order.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageOrders = defineQuery<{ readonly grid: PageRequest }, PageResult<OrderDto>>('logistics.page-orders.v1')
/** İzin: logistics.order.read */
export const GetOrder = defineQuery<{ readonly id: string }, OrderDto>('logistics.get-order.v1')
/** İzin: logistics.order.create */
export const CreateOrder = defineCommand<OrderInput, OrderDto>('logistics.create-order.v1')
/** İzin: logistics.order.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateOrder = defineCommand<
  OrderInput & { readonly id: string; readonly version: number },
  OrderDto
>('logistics.update-order.v1')
/** İzin: logistics.order.delete */
export const DeleteOrder = defineCommand<{ readonly id: string }, void>('logistics.delete-order.v1')

export type OrderStatus = 'requested' | 'planned' | 'in_transit' | 'delivered' | 'invoiced' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const OrderMachine = translated({
  initial: 'requested',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['requested', 'planned', 'in_transit', 'delivered'],
  states: [
    { id: 'requested', label: 'Araç bekliyor', tone: 'warning' },
    { id: 'planned', label: 'Araç atandı', tone: 'info' },
    { id: 'in_transit', label: 'Yolda', tone: 'info' },
    { id: 'delivered', label: 'Teslim edildi', tone: 'success' },
    { id: 'invoiced', label: 'Faturalandı' },
    { id: 'cancelled', label: 'İptal', tone: 'danger', aside: true },
  ],
  transitions: [
    { id: 'plan', label: 'Araç ata', from: ['requested'], to: 'planned', group: 'Süreç' },
    { id: 'release', label: 'Araçtan çıkar', from: ['planned'], to: 'requested', group: 'Süreç' },
    { id: 'load', label: 'Yüklendi', from: ['planned'], to: 'in_transit', group: 'Süreç' },
    { id: 'deliver', label: 'Teslim edildi', from: ['in_transit'], to: 'delivered', group: 'Süreç' },
    { id: 'invoice', label: 'Faturala', from: ['delivered'], to: 'invoiced', group: 'Süreç' },
    { id: 'uninvoice', label: 'Faturası iptal edildi', from: ['invoiced'], to: 'delivered', group: 'Süreç' },
    { id: 'cancel', label: 'İptal et', from: ['requested'], to: 'cancelled', group: 'Süreç' },
  ],
} as const satisfies {
  initial: OrderStatus
  editable: readonly OrderStatus[]
  states: ReadonlyArray<{ id: OrderStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly OrderStatus[]; to: OrderStatus; group: string }>
})

/** İzin: logistics.order.plan. Araç ata: requested → planned */
export const PlanOrder = defineCommand<PlanOrderInput, OrderDto>(
  'logistics.plan-order.v1'
)

/** İzin: logistics.order.release. Araçtan çıkar: planned → requested */
export const ReleaseOrder = defineCommand<{ readonly id: string; readonly version: number }, OrderDto>(
  'logistics.release-order.v1'
)

/** İzin: logistics.order.load. Yüklendi: planned → in_transit */
export const LoadOrder = defineCommand<{ readonly id: string; readonly version: number }, OrderDto>(
  'logistics.load-order.v1'
)

/** İzin: logistics.order.deliver. Teslim edildi: in_transit → delivered */
export const DeliverOrder = defineCommand<{ readonly id: string; readonly version: number; readonly deliveredOn: string; readonly deliveredTo?: string; /** Varsayılan `ok`; değilse açıklama zorunlu */ readonly deliveryResult?: DeliveryResult; readonly deliveryNote?: string }, OrderDto>(
  'logistics.deliver-order.v1'
)

/** İzin: logistics.order.invoice. Faturala: delivered → invoiced */
export const InvoiceOrder = defineCommand<{ readonly id: string; readonly version: number }, OrderDto>(
  'logistics.invoice-order.v1'
)

/** İzin: logistics.order.uninvoice. Faturası iptal edildi: invoiced → delivered */
export const UninvoiceOrder = defineCommand<{ readonly id: string; readonly version: number }, OrderDto>(
  'logistics.uninvoice-order.v1'
)

/** İzin: logistics.order.cancel. İptal et: requested → cancelled */
export const CancelOrder = defineCommand<{ readonly id: string; readonly version: number; readonly cancelReason: string }, OrderDto>(
  'logistics.cancel-order.v1'
)
/** İzin: logistics.order.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListOrderLinkChoices = defineQuery<
  { readonly source: 'contactsPartner' | 'baseUser' | 'financeInvoice' },
  Array<{ readonly value: string; readonly label: string }>
>('logistics.list-order-link-choices.v1')
/** Taşıma işi ekranında başka modüllerin paneli. */
export const OrderPanel = definePanelSlot<{ readonly orderId: string; readonly status: string }>(
  'logistics.order-panel'
)
export interface OrderTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: logistics.order.read. Kaydın geçmişi, en yeni önce. */
export const GetOrderTimeline = defineQuery<{ readonly id: string }, OrderTimelineItem[]>('logistics.get-order-timeline.v1')

export interface DepotRecordDto {
  readonly id: string
  readonly number: string
  readonly type: 'in' | 'out'
  readonly status: string
  readonly date: string
  /** Depoda onaylandığı gün */
  readonly doneDate: string | null
  readonly lines: ReadonlyArray<{ readonly name: string; readonly qty: string; readonly qtyDone: string; readonly uomCode: string }>
}
export interface DepotChoicesDto {
  readonly warehouses: ReadonlyArray<{ readonly value: string; readonly label: string }>
  /** Stoklu ürünler; etikette stok birimi de yazar */
  readonly products: ReadonlyArray<{ readonly value: string; readonly label: string }>
}
/** İzin: logistics.order.read. Formdaki depo ve ürün listeleri; stok modülü yoksa ya da kullanıcı stoğu göremiyorsa null. */
export const GetDepotChoices = defineQuery<Record<string, never>, DepotChoicesDto | null>('logistics.get-depot-choices.v1')
/** İzin: logistics.order.read. İşin stok modülündeki kayıtları; kullanıcı stok transferlerini göremiyorsa boş. */
export const ListOrderDepotRecords = defineQuery<{ readonly orderId: string }, DepotRecordDto[]>('logistics.list-order-depot-records.v1')
