/** Transfer emri sözleşmeleri (Modül Kitapçığı stock, "Durum makinesi" ve "Sözleşmeler"). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** `production_in` ve `production_out` iş emrinden (ReceiveProduction, ConsumeMaterials) doğar; elle açılmaz. */
export type TransferType = 'receipt' | 'delivery' | 'internal' | 'return_in' | 'return_out' | 'production_in' | 'production_out'
export type TransferStatus = 'draft' | 'waiting' | 'ready' | 'done' | 'cancelled'

/** Sevkte `picked` (sevk alanında) ve `packed` (kolilendi); kabulden doğan iç transferde `inspect` ve `putaway`; karşı deponun teslim alma emrinde `transit`. */
export type TransferStage = '' | 'picked' | 'packed' | 'inspect' | 'putaway' | 'transit'

/** Kaynak belge: satış siparişi için `{ type: 'sales.order', id, no }` */
export interface SourceRef {
  readonly type: string
  readonly id: string
  readonly no?: string
}

export interface TransferLineDto {
  readonly id: string
  readonly sequence: number
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly tracking: 'none' | 'lot' | 'serial'
  readonly uomCode: string
  readonly qtyDemand: string
  readonly qtyDone: string
  /** Adımlı sevkte sevk alanına toplanan miktar */
  readonly qtyPicked: string
  /** Açık emirde rezerve edilen miktar (stok biriminde) */
  readonly qtyReserved: string
  readonly fromLocationId: string
  readonly toLocationId: string
  readonly sourceLineId: string
  readonly unitCost: string | null
  /** Doğrulanmış hareketlerin lot/seri kırılımı */
  readonly lots: ReadonlyArray<{ readonly code: string; readonly qty: string }>
}

export interface TransferDto {
  readonly id: string
  readonly number: string
  readonly type: TransferType
  readonly status: TransferStatus
  readonly warehouseId: string
  readonly fromLocationId: string
  readonly fromLocationPath: string
  readonly toLocationId: string
  readonly toLocationPath: string
  readonly partnerId: string | null
  /** Malın sahibi cari; null ise mal şirketindir */
  readonly ownerId: string | null
  readonly deliveryAddress: string
  readonly scheduledDate: string
  readonly doneDate: string | null
  readonly source: SourceRef | null
  readonly carrier: string
  readonly carrierTaxId: string
  readonly vehiclePlate: string
  readonly trailerPlate: string
  readonly driverName: string
  readonly driverNationalId: string
  readonly backorderOfId: string | null
  readonly returnOfId: string | null
  /** Sevk ve kabulde deponun adım sayısı (1, 2, 3); depolar arası transferde 2 ise karşı depo teslim alır; diğer türlerde 1 */
  readonly steps: number
  readonly stage: TransferStage
  /** Kontrol, yerleştirme ve teslim alma emrinin doğduğu mal kabul ya da transfer */
  readonly originTransferId: string | null
  /** Bu emirden doğan kontrol, yerleştirme ve teslim alma emirleri */
  readonly followUps: ReadonlyArray<{ readonly id: string; readonly number: string; readonly status: TransferStatus; readonly stage: TransferStage }>
  /** Mal kabulde tedarikçinin irsaliye numarası ve tarihi */
  readonly documentNo: string
  readonly documentDate: string | null
  readonly notes: string
  readonly lines: readonly TransferLineDto[]
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TransferSummaryDto {
  readonly id: string
  readonly number: string
  readonly type: TransferType
  readonly status: TransferStatus
  readonly warehouseId: string
  readonly fromLocationPath: string
  readonly toLocationPath: string
  readonly scheduledDate: string
  readonly doneDate: string | null
  readonly sourceNo: string
  readonly partnerId: string | null
  readonly ownerId: string | null
  readonly stage: TransferStage
  readonly steps: number
  readonly documentNo: string
  readonly lineCount: number
}

export interface TransferLineInput {
  /** Güncellemede var olan satır: iade bağı korunur */
  readonly id?: string
  readonly variantId: string
  readonly qty: string
  /** Boşsa ürünün stok birimi; takipli üründe stok birimi olmalı */
  readonly uomCode?: string
  /** Boşsa emrin kaynak/hedef lokasyonu */
  readonly fromLocationId?: string
  readonly toLocationId?: string
  readonly sourceLineId?: string
  /** Mal kabulde giriş maliyeti (ölçek 4) */
  readonly unitCost?: string
}

export interface TransferInput {
  readonly type: TransferType
  readonly warehouseId: string
  /** Boşsa türe göre: kabulde tedarikçi → depo, sevkte depo → müşteri */
  readonly fromLocationId?: string
  readonly toLocationId?: string
  readonly partnerId?: string
  /** Malın sahibi cari (emanet mal); boşsa mal şirketindir. Başkasının malı değerlenmez, satılabilir miktara girmez. */
  readonly ownerId?: string
  readonly deliveryAddress?: string
  readonly scheduledDate: string
  readonly source?: SourceRef
  readonly carrier?: string
  readonly carrierTaxId?: string
  readonly vehiclePlate?: string
  readonly trailerPlate?: string
  readonly driverName?: string
  readonly driverNationalId?: string
  readonly documentNo?: string
  readonly documentDate?: string
  readonly notes?: string
  readonly lines: readonly TransferLineInput[]
}

/** Doğrulamada satır başına yapılan miktar; takipli üründe lot/seri kırılımı zorunlu. */
export interface ValidateLineInput {
  readonly lineId: string
  readonly qtyDone: string
  /** Lot takibinde { code, qty, expiryDate? }; seri takibinde her seri qty 1 */
  readonly lots?: ReadonlyArray<{ readonly code: string; readonly qty: string; readonly expiryDate?: string }>
  /** İç transfer ve girişte malın konduğu raf; emrin hedef lokasyonunun altında olmalı */
  readonly toLocationId?: string
  /** Okutulan barkod; stok ayarında okutma zorunluysa satırın ürününe ait olmalı */
  readonly barcode?: string
}

export interface ValidateTransferResult {
  readonly transfer: TransferDto
  /** Kısmi doğrulamada kalan miktar için açılan belge */
  readonly backorder: TransferDto | null
}

export interface TransferFilter {
  readonly types?: readonly TransferType[]
  readonly status?: TransferStatus
  /** Yalnızca açık (taslak, stok bekleyen, hazır) emirler */
  readonly openOnly?: boolean
  /** Planlanan günü bundan önce olan açık emirler */
  readonly lateBefore?: string
  readonly warehouseId?: string
  readonly partnerId?: string
}

/** İzin: stock.transfer.read */
export const ListTransfers = defineQuery<TransferFilter, TransferSummaryDto[]>('stock.list-transfers.v1')
/** İzin: stock.transfer.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTransfers = defineQuery<TransferFilter & { readonly grid: PageRequest }, PageResult<TransferSummaryDto>>('stock.page-transfers.v1')
/** İzin: stock.transfer.read */
export const GetTransfer = defineQuery<{ readonly id: string }, TransferDto>('stock.get-transfer.v1')
/** İzin: stock.transfer.read. Kaynak belgeden sevk durumunu görmek için. */
export const ListTransfersBySource = defineQuery<{ readonly type: string; readonly id: string }, TransferDto[]>(
  'stock.list-transfers-by-source.v1'
)

/** İzin: stock.transfer.create. Taslak açılır. */
export const CreateTransfer = defineCommand<TransferInput, TransferDto>('stock.create-transfer.v1')
/** İzin: stock.transfer.update. Yalnızca taslak. */
export const UpdateTransfer = defineCommand<
  Omit<TransferInput, 'type' | 'warehouseId'> & { readonly id: string; readonly version: number },
  TransferDto
>('stock.update-transfer.v1')
/**
 * İzin: stock.transfer.update. Taşıyıcı, araç ve sürücü; onaylı ve tamamlanmış çıkışta da değişir: e-İrsaliye bu
 * bilgiyle düzenlenir ve eksiği sevkten sonra fark edilebilir. Verilmeyen alan boşalır.
 */
export const UpdateTransport = defineCommand<
  Pick<TransferInput, 'carrier' | 'carrierTaxId' | 'vehiclePlate' | 'trailerPlate' | 'driverName' | 'driverNationalId'> & {
    readonly id: string
    readonly version: number
  },
  TransferDto
>('stock.update-transport.v1')
/** İzin: stock.transfer.update. Mal kabulün irsaliye bilgisi; kabulden sonra da tamamlanabilir. */
export const SetTransferDocument = defineCommand<
  { readonly id: string; readonly version: number; readonly documentNo: string; readonly documentDate?: string },
  TransferDto
>('stock.set-transfer-document.v1')
/** İzin: stock.transfer.cancel. Yoldaki malın teslim alınmamış kısmı gönderen depoya geri yazılır, teslim alma emri kapanır. */
export const ReturnFromTransit = defineCommand<{ readonly id: string }, TransferDto>('stock.return-from-transit.v1')
/** İzin: stock.adjustment.approve. Yolda kaybolan mal stoktan düşer (sayım farkı değeri), teslim alma emri kapanır. */
export const WriteOffTransit = defineCommand<{ readonly id: string }, TransferDto>('stock.write-off-transit.v1')

export interface TransferLineInsightDto {
  readonly lineId: string
  /** Ayrılan malın rafı ve lotu (stok biriminde); toplarken nereye gidileceğini söyler */
  readonly shelves: ReadonlyArray<{ readonly path: string; readonly lotCode: string | null; readonly qty: string }>
  /** Ayrılamayan miktar (stok biriminde); eksik yoksa 0 */
  readonly missing: string
  /** Eksik üründe başka depolardaki kullanılabilir miktar */
  readonly elsewhere: ReadonlyArray<{ readonly warehouseId: string; readonly warehouseName: string; readonly qty: string }>
  /** Eksik üründe bu depoya gelecek mal, tarih sırasıyla */
  readonly incoming: ReadonlyArray<{ readonly date: string; readonly qty: string; readonly no: string }>
}
/** İzin: stock.move.read. Açık çıkış emrinin satırlarında raf ve eksik bilgisi. */
export const GetTransferInsights = defineQuery<{ readonly id: string }, TransferLineInsightDto[]>('stock.get-transfer-insights.v1')
/** İzin: stock.transfer.confirm. `draft` → `ready` ya da (stok yetmiyorsa) `waiting`. */
export const ConfirmTransfer = defineCommand<{ readonly id: string }, TransferDto>('stock.confirm-transfer.v1')
/** İzin: stock.transfer.confirm. `waiting` emirde stoku yeniden dener. */
export const CheckTransferAvailability = defineCommand<{ readonly id: string }, TransferDto>(
  'stock.check-transfer-availability.v1'
)
/**
 * İzin: stock.transfer.validate. Hareketleri oluşturur ve `done` yapar; satır verilmezse talep
 * edilen miktarın tamamı. Kısmi ise kalan miktar için backorder açılır (kabul 3). Adımlı sevkte önce toplama (üç
 * adımda paketleme) biter ve toplanan miktar sevk edilir; adımlı kabulde mal kabul alanına girer, yerleştirme emri açılır.
 */
export const ValidateTransfer = defineCommand<
  { readonly id: string; readonly lines?: readonly ValidateLineInput[]; readonly date?: string; readonly documentNo?: string; readonly documentDate?: string },
  ValidateTransferResult
>('stock.validate-transfer.v1')
/** İzin: stock.transfer.cancel. Tamamlanmış emir iptal edilmez; iade belgesi açılır. */
export const CancelTransfer = defineCommand<{ readonly id: string }, TransferDto>('stock.cancel-transfer.v1')
/** İzin: stock.transfer.create. Tamamlanmış emrin ters yönlü taslak iade belgesini açar (geri alma değil). */
export const ReturnTransfer = defineCommand<
  { readonly id: string; readonly lines?: ReadonlyArray<{ readonly lineId: string; readonly qty: string }> },
  TransferDto
>('stock.return-transfer.v1')
