/** Nakliye kurallarının gördüğü tablolar, başka modüllerden okunanlar ve açılan faturalar. */
import type { TripAdvanceState, Choice, DepotChoicesDto, DepotRecordDto, OrderGoodsLine } from '../contracts/index.ts'
import type { PrintDocument } from '@atlas/sdk'
import type { TripRefs } from './trip.ts'
import type { LogisticsTables } from './tables.ts'

export interface OwnVehicle {
  readonly plate: string
  /** İstiap haddi; filoda girilmemişse null */
  readonly capacityKg: number | null
  /** Kullanımda mı; serviste, kullanım dışı ya da satılmış araç sefere verilmez */
  readonly active: boolean
}
export interface OwnDriver {
  readonly name: string
  readonly phone: string
  readonly licenseValidTo: string | null
  readonly active: boolean
}
export interface InvoiceDraft {
  readonly source: { readonly type: string; readonly id: string }
  readonly idempotencyKey: string
  readonly partnerId: string
  readonly date: string
  readonly vatRate: number
  readonly lines: readonly InvoiceDraftLine[]
  readonly notes: string
}
export interface InvoiceDraftLine {
  /** Satırın karşıladığı işin ya da seferin kimliği */
  readonly workId: string
  readonly description: string
  /** KDV hariç, TL */
  readonly net: string
  /** Boşsa tevkifat yazılmaz */
  readonly withholdingCode: string
}

/** Sefer avansının finanstaki ödemesi */
export interface AdvanceService {
  /** Nakliyecinin avans ödemesi taslağı; ödemenin kimliği */
  payCarrier(input: { readonly partnerId: string; readonly amount: string; readonly date: string; readonly accountId: string; readonly reference: string }): Promise<string>
  /** Şoför için ödeme talebi */
  payDriver(input: { readonly advanceId: string; readonly tripNo: string; readonly name: string; readonly amount: string; readonly date: string }): Promise<void>
  /** Ödenmemiş avansı geri çeker; ödendiyse false */
  withdraw(advance: { readonly id: string; readonly paymentId: string | null }): Promise<boolean>
  states(advances: ReadonlyArray<{ readonly id: string; readonly paymentId: string | null }>): Promise<ReadonlyMap<string, TripAdvanceState>>
  accounts(): Promise<readonly Choice[]>
}

/** Depoda açılacak kayıt; işin kimliğiyle açılır, aynı iş için tek açık kayıt olur. */
export interface DepotOrder {
  readonly orderId: string
  readonly orderNo: string
  readonly direction: 'in' | 'out'
  readonly warehouseId: string
  readonly partnerId: string
  /** Malın sahibi cari; kendi malımızsa boş */
  readonly ownerId?: string
  readonly date: string
  readonly plate: string
  readonly driverName: string
  readonly deliveryAddress: string
  readonly goods: readonly OrderGoodsLine[]
}
/** Stok modülü (isteğe bağlı). Kurulu değilse `ready()` false döner, iş yalnızca nakliye olarak yürür. */
export interface DepotService {
  ready(): boolean
  open(order: DepotOrder): Promise<{ readonly id: string; readonly number: string }>
  /** Açık kaydın günü, aracı ve adresi */
  update(order: DepotOrder): Promise<void>
  /** Açık kaydı iptal eder; depoda tamamlanmış kayıt varsa `completed` true döner */
  close(orderId: string): Promise<{ readonly completed: boolean }>
  choices(): Promise<DepotChoicesDto | null>
  records(orderId: string): Promise<DepotRecordDto[]>
}

/** Kaydı görme izni yoksa `undefined` döner; sefer yine açılır, ekranda "görme izniniz yok" yazar. */
export interface LogisticsServices {
  vehicle(id: string): Promise<OwnVehicle | undefined>
  driver(id: string): Promise<OwnDriver | undefined>
  /** Aracın muayene ve sigorta kayıtları (filo, yasal takip) */
  compliances(vehicleId: string): Promise<ReadonlyArray<{ readonly type: string; readonly validTo: string | null }> | undefined>
  activeVehicles(): Promise<ReadonlyArray<Choice>>
  activeDrivers(): Promise<ReadonlyArray<Choice>>
  partnerName(id: string): Promise<string>
  /** Basılan belgelerin anteti */
  company(): Promise<{ readonly legalName: string; readonly address: string; readonly phone: string; readonly email: string; readonly taxOffice: string; readonly taxNumber: string }>
  companyLogo(): Promise<PrintDocument['issuer']['logo']>
  /** Tarihte geçerli kısmi tevkifat sınırı, TL */
  withholdingLimit(date: string): Promise<string | null>
  draftInvoice(kind: 'sale' | 'purchase', draft: InvoiceDraft): Promise<string>
  /** Nakliyecinin başka kayıttan açılmamış, iptal edilmemiş TL faturaları (elle girilen ya da e-Faturadan gelen) */
  incomingBills(partnerId: string): Promise<readonly IncomingBill[]>
  /** İptal edilmemiş fatura duruyor mu? */
  invoiceExists(kind: 'sale' | 'purchase', id: string): Promise<boolean>
}

/** Nakliyecinin finanstaki alış faturası */
export interface IncomingBill {
  readonly id: string
  readonly number: string
  readonly date: string
  /** KDV hariç, TL */
  readonly net: string
  readonly posted: boolean
}

export interface LogisticsDeps {
  readonly t: LogisticsTables
  readonly s: LogisticsServices
  readonly depot: DepotService
  readonly advances: AdvanceService
  readonly tripRefs: TripRefs
}
