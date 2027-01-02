/**
 * Üst modüllerin (sales, purchase, pos, manufacturing) stoka verdiği komutlar (Modül Kitapçığı
 * stock, "Sözleşmeler"; Bölüm 2: komut aşağı, olay yukarı). Komut çağıranın transaction'ına
 * katılır. Aynı kaynak için açık emir varsa yenisi açılmaz, var olan döner (kabul 7).
 */
import { defineCommand } from '@atlas/sdk'
import type { SourceRef, TransferDto } from './transfer.ts'

export interface OrderLineInput {
  /** Kaynak belgenin satırı; sevk olayında geri döner */
  readonly sourceLineId: string
  readonly variantId: string
  readonly qty: string
  /** Kaynak belgenin birimi; boşsa stok birimi */
  readonly uomCode?: string
  /** Girişte birim maliyet (ölçek 4) */
  readonly unitCost?: string
  /** Girişte karantinaya (iadede hasarlı mal) */
  readonly quarantine?: boolean
  /** Yalnızca `complete` ile: takipli üründe lot/seri kırılımı (stok biriminde). Çıkışta boşsa eldekinden seçilir. */
  readonly lots?: ReadonlyArray<{ readonly code: string; readonly qty: string }>
}

/** Mal zaten el değiştirdiyse (mağaza kasası) emir açıldığı işlemde tamamlanır; depo onayı beklenmez. */
export interface ImmediateOrder {
  readonly complete?: boolean
  /** Yalnızca `complete` ile: stok ayarı kapalı olsa da eksiye düşebilir */
  readonly allowNegative?: boolean
}

export interface OrderResult {
  /** Stoklu satır yoksa null */
  readonly transfer: TransferDto | null
  /** Stoklu olmayan (hizmet, sarf) satırlar: kaynak belge bunları sevk edilmiş sayabilir */
  readonly skippedLineIds: readonly string[]
  /** Aynı kaynak için daha önce açılmış emir döndüyse true */
  readonly existing: boolean
}

export interface DeliveryOrderInput extends ImmediateOrder {
  readonly source: SourceRef
  readonly lines: readonly OrderLineInput[]
  /** Boşsa ilk etkin ana depo */
  readonly warehouseId?: string
  readonly partnerId?: string
  /** Malın sahibi cari; boşsa mal şirketindir */
  readonly ownerId?: string
  readonly vehiclePlate?: string
  readonly driverName?: string
  readonly deliveryAddress?: string
  /**
   * Kalan miktar için yeni emir: kaynağın tamamlanmış ya da iptal edilmiş emirleri sayılmaz, yalnızca
   * açık emri varsa o döner.
   */
  readonly remainder?: boolean
  readonly date: string
  /** Tedarikçiye iade çıkışı için `return_out`: mal müşteriye değil tedarikçiye gider, satış maliyeti oluşmaz. Varsayılan `delivery` */
  readonly kind?: 'delivery' | 'return_out'
  /** Yalnızca `return_out` ile: mal deponun karantinasından çıkar (reddedilen malın iadesi) */
  readonly fromQuarantine?: boolean
}

export interface ReceiptOrderInput extends ImmediateOrder {
  readonly source: SourceRef
  readonly lines: readonly OrderLineInput[]
  readonly warehouseId?: string
  readonly partnerId?: string
  /** Malın sahibi cari; boşsa mal şirketindir */
  readonly ownerId?: string
  readonly vehiclePlate?: string
  readonly driverName?: string
  readonly date: string
  /** Müşteri iadesi girişi için `return_in`; varsayılan `receipt` */
  readonly kind?: 'receipt' | 'return_in'
  /** Gelmeyen miktar için yeni emir: yalnızca kaynağın açık emri varsa o döner */
  readonly remainder?: boolean
}

/** İzin: stock.order.request. Sevk emri açılır ve onaylanır (`ready` ya da `waiting`); kaynağın rezervasyonu emre geçer. */
export const CreateDeliveryOrder = defineCommand<DeliveryOrderInput, OrderResult>('stock.create-delivery-order.v1')
/** İzin: stock.order.request. Mal kabul (ya da müşteri iadesi) emri açılır ve onaylanır. */
export const CreateReceiptOrder = defineCommand<ReceiptOrderInput, OrderResult>('stock.create-receipt-order.v1')
export interface RescheduleInput {
  readonly source: SourceRef
  readonly date: string
  /** Verilirse açık emrin aracı, sürücüsü ve sevk adresi de değişir; boş metin bilgiyi siler (stock 0.10.0) */
  readonly vehiclePlate?: string
  readonly driverName?: string
  readonly deliveryAddress?: string
}
/** İzin: stock.order.request. Kaynağın açık sevk ya da kabul emirlerinin planlanan tarihini (ve aracını) değiştirir. */
export const RescheduleTransferBySource = defineCommand<RescheduleInput, { readonly updated: number }>(
  'stock.reschedule-transfer-by-source.v1'
)
/**
 * İzin: stock.order.request. Kaynağın açık emirleri iptal edilir, rezervasyonu çözülür; iptal edilen emir sayısı döner.
 * `completed`: kaynağın depoda tamamlanmış ve iade alınmamış emirleri; bunlar iptal edilmez (stock 0.10.0).
 */
export const CancelTransferBySource = defineCommand<{ readonly source: SourceRef }, { readonly cancelled: number; readonly completed: number }>(
  'stock.cancel-transfer-by-source.v1'
)
/** İzin: stock.order.request. Sevk emrinden önce rezervasyon (sipariş onayında); rezerve edilen miktarlar döner. */
export const ReserveStock = defineCommand<
  { readonly source: SourceRef; readonly warehouseId?: string; readonly lines: readonly OrderLineInput[] },
  { readonly lines: ReadonlyArray<{ readonly sourceLineId: string; readonly reserved: string }> }
>('stock.reserve-stock.v1')
/** İzin: stock.order.request. Kaynağın sevk emrine bağlanmamış rezervasyonlarını çözer. */
export const ReleaseReservation = defineCommand<{ readonly source: SourceRef }, { readonly released: number }>(
  'stock.release-reservation.v1'
)

export interface AdjustReceiptCostInput {
  readonly source: SourceRef
  /** Kaynak belge satırı (ör. satın alma sipariş satırı) */
  readonly sourceLineId: string
  /** Yeni birim maliyet, kabul emrine verilen birimde ve yerel para biriminde (ölçek 4) */
  readonly unitCost: string
  /** Farkın sayılacağı eski birim maliyet; boşsa satırın kabul maliyeti. İptal edilen fatura kendi farkını böyle geri alır. */
  readonly fromCost?: string
  /**
   * Maliyeti değişen miktar (satırın biriminde); boşsa satırın bütün kabulleri. Kabuller geliş
   * sırasıyla sayılır, `skipQty` kadarı atlanır (daha önceki faturaların kapsadığı mal).
   */
  readonly qty?: string
  readonly skipQty?: string
  readonly reason?: string
}

export interface AdjustReceiptCostResult {
  /** Düzeltilen giriş hareketi sayısı */
  readonly adjusted: number
  /** Eldeki miktarın değer farkı (stok değerine) */
  readonly inventoryValue: string
  /** Tüketilmiş miktarın değer farkı (maliyet farkına) */
  readonly varianceValue: string
}

/**
 * İzin: stock.order.request. Tamamlanmış mal kabulünün maliyetini düzeltir (satıcı faturasının fiyatı
 * ya da kuru siparişten farklıysa): eldeki kısım stok değerine, tüketilmiş kısım maliyet farkına yazılır.
 */
export const AdjustReceiptCost = defineCommand<AdjustReceiptCostInput, AdjustReceiptCostResult>('stock.adjust-receipt-cost.v1')

export interface AddReceiptCostInput {
  /** Maliyeti artan malın geldiği belge (ör. satın alma siparişi) satır satır verilir */
  readonly lines: ReadonlyArray<{
    readonly source: SourceRef
    readonly sourceLineId: string
    /** Payı alan miktar, satırın biriminde; kabuller geliş sırasıyla sayılır, `skipQty` kadarı atlanır */
    readonly qty: string
    readonly skipQty: string
    /** Miktarın tamamına düşen tutar, yerel para (ölçek 2); eksi tutar daha önce eklenen payı geri alır */
    readonly amount: string
  }>
  /** Masrafı dağıtan belgenin numarası (ör. ithalat dosyası) */
  readonly documentNo: string
}

/**
 * İzin: stock.order.request. Navlun ve gümrük gibi sonradan gelen masrafı tamamlanmış mal kabulünün maliyetine ekler:
 * eldeki kısım stok değerine, tüketilmiş kısım maliyet farkına yazılır. Tutar kuruşu kuruşuna dağıtılır.
 */
export const AddReceiptCost = defineCommand<AddReceiptCostInput, AdjustReceiptCostResult>('stock.add-receipt-cost.v1')
