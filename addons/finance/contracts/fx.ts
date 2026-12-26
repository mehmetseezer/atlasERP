/** Kur farkları ve dönem sonu değerleme (Modül Kitapçığı finance, iş kuralları 8 ve 9). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface FxDifferenceDto {
  readonly id: string
  readonly number: string
  readonly date: string
  readonly partnerId: string
  readonly partnerName: string
  readonly partnerRole: 'customer' | 'supplier'
  /** Kapanan belgeler; ör. "SF-2026-000001 / TH-2026-000003" */
  readonly description: string
  readonly currencyCode: string
  readonly amountCurrency: string
  /** TRY: pozitif gelir, negatif gider */
  readonly amount: string
  readonly status: 'posted' | 'invoiced' | 'cancelled'
  /** Kur farkı faturası (taslak ya da kesinleşmiş) */
  readonly invoice: { readonly id: string; readonly number: string; readonly type: 'sale' | 'purchase' } | null
  /** Fatura açılabilir: faturadan doğmuş, faturalanmamış fark */
  readonly canInvoice: boolean
}
export interface FxDifferenceReportDto {
  readonly from: string
  readonly to: string
  readonly gain: string
  readonly loss: string
  readonly rows: readonly FxDifferenceDto[]
}

export interface FxRevaluationLineDto {
  readonly kind: 'customer' | 'supplier' | 'cashbox' | 'bank'
  readonly refId: string
  readonly name: string
  readonly amountCurrency: string
  readonly carrying: string
  readonly valued: string
  readonly difference: string
}
export interface FxRevaluationDto {
  readonly id: string
  readonly number: string
  readonly date: string
  readonly currencyCode: string
  readonly rate: string
  readonly gain: string
  readonly loss: string
  readonly status: 'posted' | 'cancelled'
  readonly cancelReason: string
  readonly version: number
}
export interface FxRevaluationDetailDto extends FxRevaluationDto {
  readonly lines: readonly FxRevaluationLineDto[]
}
export interface FxRevaluationPreviewDto {
  readonly date: string
  readonly currencies: ReadonlyArray<{
    readonly currencyCode: string
    readonly rate: string
    readonly gain: string
    readonly loss: string
    /** Değerleme yapılamıyorsa nedeni (kur yok, daha yeni değerleme var) */
    readonly problem: string
    readonly lines: readonly FxRevaluationLineDto[]
  }>
}

/** İzin: finance.report.read */
export const GetFxDifferences = defineQuery<{ readonly from?: string; readonly to?: string }, FxDifferenceReportDto>('finance.get-fx-differences.v1')
/** Farkı kur farkı faturası taslağına çevirir: gelir satış, gider alış faturasıdır. İzin: finance.fx.manage */
export const CreateFxInvoice = defineCommand<{ readonly id: string }, { readonly invoiceId: string; readonly type: 'sale' | 'purchase' }>('finance.create-fx-invoice.v1')

/** İzin (aşağıdakilerin tümü): finance.fx.manage */
export const PreviewFxRevaluation = defineQuery<{ readonly date: string }, FxRevaluationPreviewDto>('finance.preview-fx-revaluation.v1')
export const ListFxRevaluations = defineQuery<Record<string, never>, FxRevaluationDto[]>('finance.list-fx-revaluations.v1')
export const GetFxRevaluation = defineQuery<{ readonly id: string }, FxRevaluationDetailDto>('finance.get-fx-revaluation.v1')
/** Farkı olan her para birimi için bir değerleme kaydeder. */
export const PostFxRevaluation = defineCommand<{ readonly date: string }, FxRevaluationDto[]>('finance.post-fx-revaluation.v1')
/** Yalnızca para biriminin son değerlemesi iptal edilir. */
export const CancelFxRevaluation = defineCommand<
  { readonly id: string; readonly version: number; readonly reason: string },
  FxRevaluationDto
>('finance.cancel-fx-revaluation.v1')
