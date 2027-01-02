/** Vergi takvimi sözleşmeleri (ADR-0082). İzin: accounting.vat.manage */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export type TaxKindDto = 'vat1' | 'vat2' | 'withholding' | 'provisional' | 'annual' | 'e_ledger'
export type TaxStateDto = 'filed' | 'none' | 'late' | 'due' | 'upcoming'
export const TaxpayerOptions = translated([
  { value: 'corporate', label: 'Kurumlar vergisi (A.Ş., Ltd. Şti., kooperatif)' },
  { value: 'income', label: 'Gelir vergisi (şahıs işletmesi)' },
] as const)
export const WithholdingOptions = translated([
  { value: 'monthly', label: 'Her ay' },
  { value: 'quarterly', label: 'Üç ayda bir (10 ve altı çalışan)' },
] as const)
export const ELedgerOptions = translated([
  { value: 'none', label: 'Kullanılmıyor' },
  { value: 'monthly', label: 'Her ay' },
  { value: 'quarterly', label: 'Geçici vergi dönemlerinde' },
] as const)

export interface TaxFilingDto {
  /** Türü ve dönemi taşır: "vat1-2026-12" */
  readonly id: string
  readonly kind: TaxKindDto
  /** "2026-12", "2026-Q4" ya da "2026" */
  readonly period: string
  readonly from: string
  readonly to: string
  /** Son gün; hafta sonu, tatil ve elle uzatma işlenmiş */
  readonly dueDate: string
  readonly extended: boolean
  readonly state: TaxStateDto
  readonly filedOn: string
  readonly reference: string
  readonly amount: string
  readonly note: string
  /** Kayıt henüz yoksa 0 */
  readonly version: number
}
export interface TaxPartDto {
  /** `ledger`: 360/361 gibi hesap hareketi; diğerleri ön hesabın satırları */
  readonly key: 'output' | 'deduction' | 'reverse_charge' | 'taxes' | 'social_security' | 'profit' | 'additions' | 'deductions' | 'losses' | 'base' | 'tax' | 'credits' | 'previous'
  readonly amount: string
}
export interface TaxFilingDetailDto extends TaxFilingDto {
  /** Kayıtlara göre ödenecek tutar; hesaplanamıyorsa null */
  readonly suggestion: { readonly amount: string; readonly rate: string; readonly parts: readonly TaxPartDto[] } | null
  /** KDV beyannamelerinde hazırlığın dönemi */
  readonly periodId: string
  readonly vatReturnStatus: 'none' | 'draft' | 'final' | ''
  /** Dönemin kilitlenmemiş ayları; e-Defter kilitten önce oluşturulmaz */
  readonly unlocked: readonly string[]
  readonly inputs: { readonly additions: string; readonly deductions: string; readonly losses: string; readonly credits: string }
  /** Verilince borç ödenir: son ödeme günü */
  readonly payBy: string
}
export interface TaxCalendarDto {
  /** Takip başlatılmamışsa false; liste boştur */
  readonly started: boolean
  readonly years: readonly number[]
  readonly rows: readonly TaxFilingDto[]
}
/** Dönemi `year` içinde olanlar; verilmezse bekleyenler ve `days` (varsayılan 45) gün içinde son günü gelecekler */
export const GetTaxCalendar = defineQuery<{ readonly year?: number; readonly days?: number }, TaxCalendarDto>('accounting.get-tax-calendar.v1')
export const GetTaxFiling = defineQuery<{ readonly id: string }, TaxFilingDetailDto>('accounting.get-tax-filing.v1')

type Ref = { readonly id: string; readonly version: number }
export const FileTaxReturn = defineCommand<
  Ref & { readonly filedOn?: string; readonly reference?: string; readonly amount?: string; readonly note?: string },
  TaxFilingDetailDto
>('accounting.file-tax-return.v1')
/** "Verildi" kaydını geri alır. */
export const ReopenTaxReturn = defineCommand<Ref, TaxFilingDetailDto>('accounting.reopen-tax-return.v1')
/** Uzatılan son gün ve vergi ön hesabının elle girilen kalemleri */
export const SaveTaxFiling = defineCommand<
  Ref & { readonly dueDate?: string; readonly additions?: string; readonly deductions?: string; readonly losses?: string; readonly credits?: string },
  TaxFilingDetailDto
>('accounting.save-tax-filing.v1')
