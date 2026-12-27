/** Kasa ekranının sözleşmeleri: satış, askıya alma, iade, iptal, yönetici onayı ve vardiya. */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { ReceiptDto } from './receipt.ts'
import type { ShiftDto } from './shift.ts'

export const PaymentMethodOptions = translated([
  { value: 'cash', label: 'Nakit' },
  { value: 'card', label: 'Kart' },
  { value: 'gift', label: 'Hediye çeki' },
] as const)
export type PaymentMethodDto = (typeof PaymentMethodOptions)[number]['value']

/** Kasanın mali belgeyi nasıl düzenlediği; bunların dışındaki değer bağlı ÖKC sağlayıcısının kodudur */
export const FISCAL_EARCHIVE = ''
export const FISCAL_MANUAL = 'manual'

export interface CatalogItemDto {
  readonly variantId: string
  readonly code: string
  readonly name: string
  readonly category: string
  readonly tracked: boolean
  readonly saleUomCode: string
  /** KDV dahil raf fiyatı, birim başına */
  readonly prices: ReadonlyArray<{ readonly uomCode: string; readonly price: string }>
  readonly taxRate: string
  readonly barcodes: ReadonlyArray<{ readonly barcode: string; readonly uomCode: string; readonly qty: string }>
}

export interface CartLineInput {
  readonly variantId: string
  readonly uomCode: string
  readonly qty: string
  /** Kasada gösterilen KDV dahil birim fiyat; sunucu fiyat listesiyle karşılaştırır */
  readonly unitPrice: string
  /** Yüzde */
  readonly discountRate?: string
  readonly barcode?: string
}

export interface PaymentInput {
  readonly method: PaymentMethodDto
  /** Fişe sayılan tutar; para üstü hariç */
  readonly amount: string
  /** Müşterinin verdiği nakit */
  readonly tendered?: string
  readonly cardLast4?: string
  readonly authCode?: string
  readonly giftCode?: string
}

export interface BuyerInput {
  readonly taxId: string
  readonly name: string
  readonly taxOffice?: string
  readonly street: string
  readonly district: string
  readonly city: string
  readonly email?: string
}

export interface CheckoutInput {
  /** Kasada sepet açılırken üretilen kimlik; aynı kimlik ikinci fişi açmaz (iş kuralı 8) */
  readonly uuid: string
  readonly registerId: string
  readonly lines: readonly CartLineInput[]
  readonly payments: readonly PaymentInput[]
  readonly partnerId?: string
  /** Müşteri fatura istedi: e-Arşiv düzenlenir */
  readonly buyer?: BuyerInput
  /** Sınırı aşan iskontonun yönetici onayı */
  readonly approvalId?: string
  /** Bağlı olmayan cihazın bastığı fişin numarası */
  readonly ecrReceiptNo?: string
  /** Bağlantı kesikken yapılan satış: gerçekleşme anı */
  readonly offlineAt?: string
}

export interface EcrRequestDto {
  readonly providerCode: string
  readonly deviceId: string
  readonly model: string
  readonly sale: import('./ecr.ts').EcrSale
}

export interface CheckoutResult {
  readonly receipt: ReceiptDto
  /** Fiş cihazda basılmayı bekliyor; satış cihaz yanıtından sonra tamamlanır (iş kuralı 4) */
  readonly ecr?: EcrRequestDto
}

/** İzin: pos.terminal.sell. Satışı kaydeder; bağlı ÖKC yoksa tamamlar. */
export const BeginSale = defineCommand<CheckoutInput & { readonly deferStock?: boolean }, CheckoutResult>('pos.begin-sale.v1')
/** İzin: pos.terminal.sell. Cihazın verdiği fiş numarasıyla satışı tamamlar. */
export const CompleteSale = defineCommand<{ readonly id: string; readonly ecrReceiptNo: string }, ReceiptDto>('pos.complete-sale.v1')
/**
 * İzin: pos.terminal.sell. Cihaz hatası: satış tamamlanmaz, mağaza müdürü ve teknik sorumlu bilgilendirilir. `uncertain`:
 * cihaz fişi basmış olabilir, satış aynı içerikle yeniden denenir.
 */
export const FailSale = defineCommand<{ readonly id: string; readonly message: string; readonly uncertain?: boolean }, void>('pos.fail-sale.v1')

export interface ParkInput {
  readonly uuid: string
  readonly registerId: string
  readonly lines: readonly CartLineInput[]
  readonly partnerId?: string
  readonly note?: string
}
/** İzin: pos.terminal.sell */
export const ParkSale = defineCommand<ParkInput, ReceiptDto>('pos.park-sale.v1')
/** İzin: pos.terminal.sell. Askıdaki satışı siler. */
export const DiscardParked = defineCommand<{ readonly id: string }, void>('pos.discard-parked.v1')

export interface GiftCardSaleInput {
  readonly uuid: string
  readonly registerId: string
  readonly code: string
  readonly amount: string
  readonly validTo?: string
  readonly payment: PaymentInput
}
/** İzin: pos.terminal.sell. Hediye çeki satışı: KDV'siz tahsilattır, mali belge çek harcanınca düzenlenir. */
export const SellGiftCard = defineCommand<GiftCardSaleInput, ReceiptDto>('pos.sell-gift-card.v1')
/** İzin: pos.terminal.sell */
export const CheckGiftCard = defineQuery<{ readonly code: string }, { readonly balance: string; readonly validTo: string | null }>('pos.check-gift-card.v1')

export interface ReturnableDto {
  readonly receiptId: string
  readonly number: string
  readonly soldOn: string
  readonly lines: ReadonlyArray<{
    readonly lineId: string
    readonly variantId: string
    readonly name: string
    readonly uomCode: string
    readonly tracked: boolean
    /** Satılan − daha önce iade edilen */
    readonly qty: string
    /** Kalan miktarın iade tutarı */
    readonly total: string
  }>
}
/** İzin: pos.terminal.return. Fiş numarası, ÖKC fiş numarası ya da e-Arşiv numarasıyla iade edilebilecek satırlar. */
export const FindReturnable = defineQuery<{ readonly registerId: string; readonly number: string }, ReturnableDto>('pos.find-returnable.v1')

export interface ReturnInput {
  readonly uuid: string
  readonly registerId: string
  /** Boşsa fişsiz iade: ayar ve yönetici onayı ister (iş kuralı 9) */
  readonly receiptId?: string
  readonly lines: ReadonlyArray<{
    /** Asıl fişin satırı */
    readonly lineId?: string
    /** Fişsiz iadede */
    readonly variantId?: string
    readonly uomCode?: string
    readonly qty: string
    /** Takipli üründe geri alınan lot ya da seri numarası */
    readonly lot?: string
  }>
  readonly method: 'cash' | 'card'
  readonly reason: string
  readonly approvalId?: string
}
/** İzin: pos.terminal.return */
export const RegisterReturn = defineCommand<ReturnInput, ReceiptDto>('pos.register-return.v1')

/** İzin: pos.terminal.void. İptal edilecek fişin denetimi; bağlı cihazda basıldıysa iptal çağrısının bilgisi. */
export const GetVoidRequest = defineQuery<
  { readonly id: string },
  { readonly ecr?: { readonly providerCode: string; readonly deviceId: string; readonly model: string; readonly receiptNo: string } }
>('pos.get-void-request.v1')
/** İzin: pos.terminal.void. Aynı vardiyadaki fişi iptal eder; stok geri girer, e-Arşiv iptal edilir. */
export const VoidReceipt = defineCommand<{ readonly id: string; readonly reason: string }, ReceiptDto>('pos.void-receipt.v1')

export type ApprovalPurpose = 'discount' | 'return' | 'difference'
export type ApprovalResult = { readonly approved: true; readonly approvalId: string } | { readonly approved: false; readonly message: string }
/**
 * İzin: pos.terminal.sell. Mağaza yöneticisi kasada PIN'iyle onaylar; onay 10 dakika geçerlidir ve bir kez kullanılır.
 * Yanlış PIN hata değil sonuçtur: deneme sayısı saklanır, beş yanlışta PIN 15 dakika kilitlenir.
 */
export const RequestApproval = defineCommand<
  { readonly registerId: string; readonly managerId: string; readonly pin: string; readonly purpose: ApprovalPurpose },
  ApprovalResult
>('pos.request-approval.v1')
/** İzin: pos.cashier.set-pin. Boş PIN kaldırır. */
export const SetCashierPin = defineCommand<{ readonly id: string; readonly pin: string }, void>('pos.set-cashier-pin.v1')

/** İzin: pos.shift.open */
export const OpenShift = defineCommand<{ readonly registerId: string; readonly openingCash: string }, ShiftDto>('pos.open-shift.v1')
/** İzin: pos.shift.close. Kasadan para çıkışı (bankaya yatırma, masraf) ya da girişi. */
export const AddCashMove = defineCommand<
  { readonly shiftId: string; readonly direction: 'in' | 'out'; readonly amount: string; readonly reason: string },
  void
>('pos.add-cash-move.v1')
/** İzin: pos.shift.close. Sayımı kaydeder; finans ve stok aktarımı arka planda yapılır, bitince vardiya kapanır. */
export const CloseShift = defineCommand<
  { readonly shiftId: string; readonly countedCash: string; readonly zReportNo?: string; readonly note?: string; readonly approvalId?: string },
  ShiftDto
>('pos.close-shift.v1')
/** İzin: pos.shift.close. Cihazdan alınamayan ya da bağlı olmayan cihazın Z raporu numarası. */
export const SetZReport = defineCommand<{ readonly shiftId: string; readonly zReportNo: string }, void>('pos.set-z-report.v1')
/** İzin: pos.shift.close. Hatada kalan aktarımı yeniden dener. */
export const RetryShiftPosting = defineCommand<{ readonly shiftId: string }, void>('pos.retry-shift-posting.v1')
/** İzin: pos.terminal.sell. Bir saatten uzun bekleyen çevrim dışı satışları teknik sorumluya bildirir. */
export const ReportLateSync = defineCommand<{ readonly registerId: string; readonly count: number; readonly oldest: string }, void>('pos.report-late-sync.v1')

/** İzin: pos.register.read. Kasa kartının seçim listeleri; finansı göremeyen kullanıcıda hesap listeleri boştur. */
export const ListRegisterLookups = defineQuery<
  Record<string, never>,
  {
    readonly cashboxes: ReadonlyArray<{ readonly value: string; readonly label: string }>
    readonly cardAccounts: ReadonlyArray<{ readonly value: string; readonly label: string }>
    readonly ecrProviders: ReadonlyArray<{ readonly value: string; readonly label: string }>
  }
>('pos.list-register-lookups.v1')

export interface TerminalRegisterDto {
  readonly id: string
  readonly label: string
  readonly storeName: string
  readonly shift: { readonly id: string; readonly number: string; readonly mine: boolean } | null
}
/** İzin: pos.terminal.sell. Kullanıcının mağazalarındaki kasalar. */
export const ListTerminalRegisters = defineQuery<Record<string, never>, TerminalRegisterDto[]>('pos.list-terminal-registers.v1')

export interface ParkedSaleDto {
  readonly id: string
  readonly uuid: string
  readonly at: string
  readonly note: string
  readonly total: string
  /** Yazar kasanın yanıtı bekleniyor: satış değiştirilmeden yeniden denenir */
  readonly pending: boolean
  readonly partnerId: string | null
  readonly partnerName: string
  readonly lines: ReadonlyArray<CartLineInput & { readonly name: string }>
}
export interface TerminalStateDto {
  readonly register: { readonly id: string; readonly code: string; readonly name: string }
  readonly store: { readonly id: string; readonly name: string; readonly address: string }
  /** `provider`: bağlı cihaz; `manual`: numarası elle girilen cihaz; `earchive`: e-Arşiv */
  readonly fiscal: 'provider' | 'manual' | 'earchive'
  readonly cardAllowed: boolean
  readonly shift: ShiftDto | null
  /** Kullanıcı bu vardiyada satış yapabilir */
  readonly canSell: boolean
  readonly role: 'cashier' | 'manager'
  /** Yüzde; sınırsızsa 100 */
  readonly discountLimit: string
  /** KDV dahil bu tutar ve üstünde alıcı bilgisi zorunludur */
  readonly invoiceLimit: string
  readonly offlineHours: number
  readonly returnWithoutReceipt: boolean
  readonly managers: ReadonlyArray<{ readonly id: string; readonly name: string }>
  readonly parked: readonly ParkedSaleDto[]
}
/** İzin: pos.terminal.sell */
export const GetTerminal = defineQuery<{ readonly registerId: string }, TerminalStateDto>('pos.get-terminal.v1')
/** İzin: pos.terminal.sell. Kasanın çevrim dışı da kullandığı ürün ve fiyat listesi. */
export const GetTerminalCatalog = defineQuery<{ readonly registerId: string }, CatalogItemDto[]>('pos.get-terminal-catalog.v1')
/** İzin: pos.terminal.sell. Miktara bağlı fiyatlar için sepetin güncel birim fiyatları. */
export const PriceCart = defineQuery<
  { readonly registerId: string; readonly lines: ReadonlyArray<Pick<CartLineInput, 'variantId' | 'uomCode' | 'qty'>> },
  ReadonlyArray<{ readonly unitPrice: string; readonly taxRate: string }>
>('pos.price-cart.v1')
/** İzin: pos.terminal.sell */
export const FindTerminalPartners = defineQuery<{ readonly search: string }, Array<{ readonly value: string; readonly label: string }>>('pos.find-terminal-partners.v1')

export interface ReceiptDetailDto extends ReceiptDto {
  /** Cariyi görme izni yoksa boş */
  readonly partnerName: string
  readonly storeName: string
  readonly storeAddress: string
  readonly registerName: string
  readonly cashierName: string
  readonly originalNumber: string
  readonly lines: ReadonlyArray<{
    readonly id: string
    readonly variantId: string
    readonly name: string
    readonly qty: string
    readonly uomCode: string
    readonly unitPrice: string
    readonly discountRate: string
    readonly discount: string
    readonly taxRate: string
    readonly total: string
  }>
  readonly payments: ReadonlyArray<{ readonly method: PaymentMethodDto; readonly amount: string; readonly tendered: string | null; readonly cardLast4: string; readonly authCode: string }>
  readonly returns: ReadonlyArray<{ readonly id: string; readonly number: string; readonly total: string }>
  /** Aynı açık vardiyada: iptal edilebilir */
  readonly voidable: boolean
}
/** İzin: pos.receipt.read */
export const GetReceiptDetail = defineQuery<{ readonly id: string }, ReceiptDetailDto>('pos.get-receipt-detail.v1')

export interface ShiftDetailDto extends ShiftDto {
  readonly registerName: string
  readonly storeName: string
  readonly cashierName: string
  readonly moves: ReadonlyArray<{ readonly direction: 'in' | 'out'; readonly amount: string; readonly reason: string; readonly at: string }>
  /** Bağlı ÖKC sağlayıcısı; Z raporu kapanışta cihazdan alınır */
  readonly ecr: { readonly providerCode: string; readonly deviceId: string; readonly model: string } | null
}
/** İzin: pos.shift.read */
export const GetShiftDetail = defineQuery<{ readonly id: string }, ShiftDetailDto>('pos.get-shift-detail.v1')
