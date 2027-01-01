/** Nakliye kurallarının gördüğü tablolar, başka modüllerden okunanlar ve açılan faturalar. */
import type { Choice } from '../contracts/index.ts'
import type { TripRefs } from './trip.ts'
import type { LogisticsTables } from './tables.ts'

export interface OwnVehicle {
  readonly plate: string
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
  readonly description: string
  /** KDV hariç, TL */
  readonly net: string
  readonly vatRate: number
  /** Boşsa tevkifat yazılmaz */
  readonly withholdingCode: string
  readonly notes: string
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
  readonly tripRefs: TripRefs
}
