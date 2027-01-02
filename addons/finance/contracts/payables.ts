/** Ödenecekler, ödemesi durdurulan fatura ve düzenli ödemeler (ADR-0081). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { InvoiceDetailDto } from './invoices.ts'
import type { CashPurpose } from './treasury.ts'

export type PayableKindDto = 'bill' | 'request' | 'instrument' | 'planned'
export type PayableBucketDto = 'overdue' | 'week' | 'next' | 'later'
export interface PayableRowDto {
  readonly kind: PayableKindDto
  /** Fatura, talep, çek/senet ya da düzenli ödeme */
  readonly id: string
  readonly partnerId: string | null
  /** Kime ödenecek */
  readonly title: string
  readonly docNo: string
  readonly dueDate: string
  readonly bucket: PayableBucketDto
  readonly amount: string
  readonly currencyCode: string
  /** TL karşılığı, bugünün kuruyla */
  readonly amountLocal: string
  /** Vade sırasıyla buraya kadar ödenince kalan para; bakiye görme izni yoksa ya da ödeme durdurulduysa null */
  readonly remaining: string | null
  readonly holdReason: string
  /** Faturanın bulunduğu taslak ödeme önerisi */
  readonly run: { readonly id: string; readonly number: string } | null
}
export interface PayablesDto {
  readonly today: string
  readonly until: string
  /** Kasa ve vadesiz hesaplar (TL); bütün bakiyeleri görme izni yoksa null */
  readonly available: string | null
  readonly totals: Readonly<Record<PayableBucketDto, string>>
  readonly held: string
  /** Paranın yetmediği ilk gün */
  readonly shortOn: string | null
  readonly rows: readonly PayableRowDto[]
  /** İzin olmadığı için listeye katılmayan türler */
  readonly hidden: readonly PayableKindDto[]
}
/** İzin: finance.payment.read. Bugünden `days` gün sonrasına kadar (varsayılan 30) ödenecekler ve gecikenler. */
export const GetPayables = defineQuery<{ readonly days?: number }, PayablesDto>('finance.get-payables.v1')

/** İzin: finance.vendor-bill.hold. Ödemesi durdurulan fatura önerilmez, otomatik kapanmaz ve ödenemez. */
export const HoldVendorBill = defineCommand<{ readonly id: string; readonly version: number; readonly reason: string }, InvoiceDetailDto>('finance.hold-vendor-bill.v1')
export const ReleaseVendorBill = defineCommand<{ readonly id: string; readonly version: number }, InvoiceDetailDto>('finance.release-vendor-bill.v1')

export const PlannedKindOptions = translated([
  { value: 'entry', label: 'Vergi, SGK ve masraf (faturasız)' },
  { value: 'partner', label: 'Faturası gelecek ödeme (kira, aidat, abonelik)' },
  { value: 'loan', label: 'Kredi taksiti' },
] as const)
export const PlannedFrequencyOptions = translated([
  { value: 'monthly', label: 'Her ay' },
  { value: 'quarterly', label: 'Üç ayda bir' },
  { value: 'yearly', label: 'Yılda bir' },
  { value: 'once', label: 'Bir kez' },
] as const)
export type PlannedKindDto = (typeof PlannedKindOptions)[number]['value']
export type PlannedFrequencyDto = (typeof PlannedFrequencyOptions)[number]['value']

export interface PlannedPaymentInput {
  readonly name: string
  readonly kind: PlannedKindDto
  /** `entry`: paranın karşılığı */
  readonly purpose?: CashPurpose
  /** `partner`: faturası beklenen cari */
  readonly partnerId?: string
  /** `loan`: taksitin anaparası bu kredi hesabına yazılır */
  readonly loanAccountId?: string
  /** TL, tahmini */
  readonly amount: string
  readonly frequency: PlannedFrequencyDto
  readonly nextDate: string
  readonly endDate?: string
  /** Ödenen hesap (isteğe bağlı) */
  readonly cashboxId?: string
  readonly bankAccountId?: string
  readonly note?: string
  readonly isActive?: boolean
}
export interface PlannedPaymentDto {
  readonly id: string
  readonly name: string
  readonly kind: PlannedKindDto
  readonly purpose: CashPurpose | ''
  readonly partnerId: string | null
  readonly partnerName: string
  readonly loanAccountId: string | null
  readonly loanAccountName: string
  readonly amount: string
  readonly frequency: PlannedFrequencyDto
  /** Sıradaki ödeme günü; faturası gelen dönem atlanır, plan bittiyse boş */
  readonly dueDate: string
  readonly nextDate: string
  readonly endDate: string
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly accountName: string
  readonly note: string
  readonly isActive: boolean
  readonly version: number
}
type Ref = { readonly id: string; readonly version: number }
/** İzin: finance.payment.read */
export const ListPlannedPayments = defineQuery<Record<string, never>, PlannedPaymentDto[]>('finance.list-planned-payments.v1')
export const GetPlannedPayment = defineQuery<{ readonly id: string }, PlannedPaymentDto>('finance.get-planned-payment.v1')
/** İzin: finance.planned-payment.manage */
export const CreatePlannedPayment = defineCommand<PlannedPaymentInput, PlannedPaymentDto>('finance.create-planned-payment.v1')
export const UpdatePlannedPayment = defineCommand<PlannedPaymentInput & Ref, PlannedPaymentDto>('finance.update-planned-payment.v1')
export const DeletePlannedPayment = defineCommand<{ readonly id: string }, void>('finance.delete-planned-payment.v1')
/**
 * İzin: finance.planned-payment.manage ve hesapta işlem izni. Fişi kesinleştirir ve planı sonraki güne taşır. Kredi
 * taksitinde anapara kredi hesabına virman, faiz ayrı çıkış fişidir.
 */
export const PayPlannedPayment = defineCommand<
  Ref & { readonly amount: string; readonly interest?: string; readonly date?: string; readonly cashboxId?: string; readonly bankAccountId?: string },
  { readonly cashEntryIds: readonly string[]; readonly nextDate: string }
>('finance.pay-planned-payment.v1')
/** İzin: finance.planned-payment.manage. Bu dönem ödenmeyecek ya da başka yoldan ödendi: plan sonraki güne geçer. */
export const SkipPlannedPayment = defineCommand<Ref, PlannedPaymentDto>('finance.skip-planned-payment.v1')
