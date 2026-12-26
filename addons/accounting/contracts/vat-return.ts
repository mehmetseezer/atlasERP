/** KDV beyanname hazırlığı sözleşmeleri (iş kuralı 8). İzin: accounting.vat.manage ve finance.report.read */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type VatReturnSectionDto = 'taxable' | 'withheld' | 'other' | 'exempt' | 'deduction' | 'reverse_charge'
export interface VatReturnRowDto {
  readonly section: VatReturnSectionDto
  readonly kind: 'sale' | 'purchase' | 'sale_return' | 'purchase_return' | 'reverse_charge' | 'manual'
  readonly rate: string
  readonly code: string
  readonly description: string
  readonly count: number
  readonly base: string
  readonly vat: string
  readonly withheld: string
  readonly declared: string
}
export interface VatAdjustmentDto {
  /** `other`: hesaplanan KDV'ye, `deduction`: indirimlere eklenir */
  readonly section: 'other' | 'deduction'
  readonly description: string
  readonly base: string
  readonly vat: string
}
export interface VatReturnPeriodDto {
  readonly periodId: string
  readonly periodName: string
  readonly endDate: string
  readonly status: 'none' | 'draft' | 'final'
  /** Yalnızca kesin hazırlıkta dolu */
  readonly payable: string
  readonly carriedOut: string
}
export interface VatReturnDto extends VatReturnPeriodDto {
  readonly rows: readonly VatReturnRowDto[]
  readonly adjustments: readonly VatAdjustmentDto[]
  readonly output: string
  readonly currentDeduction: string
  readonly carriedIn: string
  /** `manual`: elle, `previous`: önceki dönemin kesin hazırlığı, `ledger`: 190 hesabının bakiyesi */
  readonly carriedInSource: 'manual' | 'previous' | 'ledger'
  readonly deduction: string
  readonly reverseCharge: string
  /** Belgelere göre beklenen ve defterdeki dönem hareketi (391 ve 191) */
  readonly checks: ReadonlyArray<{
    readonly accountCode: string
    readonly expected: string
    readonly ledger: string
    readonly difference: string
  }>
  /** Kesinleştirmeyi ya da yeniden açmayı engelleyen durum; yoksa boş */
  readonly problem: string
  /** Kayıt henüz yoksa 0 */
  readonly version: number
}

export const ListVatReturns = defineQuery<{ readonly year?: number }, VatReturnPeriodDto[]>('accounting.list-vat-returns.v1')
/** `id`: dönem */
export const GetVatReturn = defineQuery<{ readonly id: string }, VatReturnDto>('accounting.get-vat-return.v1')

type Ref = { readonly periodId: string; readonly version: number }
/** Önceki dönem devrini ve elle eklenen satırları kaydeder. `carriedIn` boşsa kendiliğinden bulunur. */
export const SaveVatReturn = defineCommand<
  Ref & { readonly carriedIn?: string; readonly adjustments: readonly VatAdjustmentDto[] },
  VatReturnDto
>('accounting.save-vat-return.v1')
/** Tabloyu dondurur; sonradan kesilen ya da iptal edilen belge değiştirmez. */
export const FinalizeVatReturn = defineCommand<Ref, VatReturnDto>('accounting.finalize-vat-return.v1')
export const ReopenVatReturn = defineCommand<Ref, VatReturnDto>('accounting.reopen-vat-return.v1')
