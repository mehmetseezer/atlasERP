/**
 * Finansal ana veri sözleşmeleri (Base, "Finansal ana veri" ve "Sözleşmeler"). Diğer modüller
 * para birimi, kur, vergi, ödeme ve teslim koşullarını yalnızca bu sorgular üzerinden okur.
 *
 * Tutarlar ve kurlar ondalık metin olarak taşınır ("1250.00", "51.213100"); float kullanılmaz.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type RateType = 'buying' | 'selling' | 'effective_buying' | 'effective_selling'
export type RateSource = 'tcmb' | 'manual'
export type TaxType =
  'vat' | 'withholding_vat' | 'special_consumption' | 'stamp' | 'income_withholding' | 'communication' | 'accommodation'
export type TaxScope = 'sale' | 'purchase' | 'both'

export interface CurrencyDto {
  /** ISO 4217 */
  readonly code: string
  readonly numericCode: string
  readonly name: string
  readonly symbol: string
  readonly minorUnits: number
  readonly isActive: boolean
  readonly version: number
}

export interface CurrencyRateDto {
  readonly currencyCode: string
  /** Kurun ait olduğu gün (TCMB bülten tarihi), YYYY-MM-DD */
  readonly date: string
  readonly type: RateType
  /** 1 birimin TL karşılığı, 6 ondalık */
  readonly rate: string
  readonly source: RateSource
}

export interface TaxCodeDto {
  readonly code: string
  readonly name: string
}

/** GİB UBL-TR kod listesindeki bölüm. */
export type TaxExemptionType =
  'vat_partial' | 'vat_full' | 'vat_other' | 'excise' | 'accommodation' | 'special_base' | 'export_registered'

export interface TaxExemptionDto {
  readonly code: string
  readonly name: string
  readonly type: TaxExemptionType
}

export interface WithholdingTypeDto {
  readonly code: string
  readonly name: string
  readonly rate: { readonly numerator: number; readonly denominator: number }
}

/** Kısmi tevkifatın alt sınırı: KDV dahil bedeli `amount`'u (TRY) aşmayan işlemde tevkifat yapılmaz. */
export interface WithholdingLimitDto {
  readonly validFrom: string
  readonly amount: string
}

export interface TaxDto {
  readonly id: string
  readonly type: TaxType
  readonly name: string
  readonly rate: { readonly numerator: number; readonly denominator: number }
  /** Okunur oran: "%20" veya "5/10" */
  readonly rateText: string
  readonly scope: TaxScope
  readonly gibCode: string
  readonly exemptionCode: string
  readonly withholdingCode: string
  readonly validFrom: string
  readonly validTo: string
  /** Oranı değiştirilerek yerine gelen kayıt */
  readonly replacedById: string
  readonly isActive: boolean
  readonly version: number
}

export interface TaxInput {
  readonly type: TaxType
  readonly name: string
  readonly rateNumerator: number
  readonly rateDenominator: number
  readonly scope: TaxScope
  readonly gibCode?: string
  readonly exemptionCode?: string
  readonly withholdingCode?: string
  readonly validFrom: string
  readonly validTo?: string
}

export interface PaymentTermLineDto {
  /** Yüzde, 2 ondalık: "50.00" */
  readonly percent: string
  readonly days: number
  readonly dayOfMonth: number
}

export interface PaymentTermDto {
  readonly id: string
  readonly name: string
  readonly lines: readonly PaymentTermLineDto[]
  /** "%50 peşin, %50 30 gün" */
  readonly summary: string
  readonly isActive: boolean
  readonly version: number
}

export interface PaymentTermInput {
  readonly name: string
  readonly lines: ReadonlyArray<{ readonly percent: string; readonly days: number; readonly dayOfMonth?: number }>
  readonly isActive?: boolean
}

export interface IncotermDto {
  readonly code: string
  readonly name: string
  /** any: her taşıma türü · sea: deniz ve iç su yolu */
  readonly transport: 'any' | 'sea'
}

export interface TcmbRateInput {
  readonly currencyCode: string
  readonly unit: number
  readonly forexBuying?: string
  readonly forexSelling?: string
  readonly banknoteBuying?: string
  readonly banknoteSelling?: string
}

// --- Sorgular -------------------------------------------------------------------------------

export const ListCurrencies = defineQuery<{ readonly includeInactive?: boolean }, CurrencyDto[]>(
  'base.list-currencies.v1'
)
export const ListCurrencyRates = defineQuery<
  { readonly date?: string; readonly currencyCode?: string },
  CurrencyRateDto[]
>('base.list-currency-rates.v1')
/**
 * Verilen gün için geçerli kur: o gün veya öncesindeki son kur (hafta sonu ve tatilde son iş
 * gününün kuru). Aynı gün için elle girilen kur TCMB kurundan önceliklidir. TRY için 1.
 */
/**
 * Bir para biriminin son günlerdeki kurları (yeniden eskiye). Her gün ve tür için bir kur;
 * aynı gün elle girilen kur TCMB kurundan önceliklidir. limit gün sayısıdır (varsayılan 10, en çok 60).
 */
export const ListCurrencyRateHistory = defineQuery<
  { readonly currencyCode: string; readonly type?: RateType; readonly limit?: number },
  CurrencyRateDto[]
>('base.list-currency-rate-history.v1')
export const GetCurrencyRate = defineQuery<
  { readonly currencyCode: string; readonly date: string; readonly type?: RateType },
  CurrencyRateDto
>('base.get-currency-rate.v1')
export const ConvertMoney = defineQuery<
  {
    readonly amount: string
    readonly from: string
    readonly to: string
    readonly date: string
    readonly type?: RateType
  },
  { readonly amount: string; readonly currency: string; readonly rates: readonly CurrencyRateDto[] }
>('base.convert-money.v1')

export const ListTaxCodes = defineQuery<Record<string, never>, TaxCodeDto[]>('base.list-tax-codes.v1')
export const ListTaxExemptions = defineQuery<Record<string, never>, TaxExemptionDto[]>('base.list-tax-exemptions.v1')
export const ListWithholdingTypes = defineQuery<Record<string, never>, WithholdingTypeDto[]>(
  'base.list-withholding-types.v1'
)
/** Tarihte geçerli kısmi tevkifat sınırı; kayıt yoksa null (sınır uygulanmaz) */
export const GetWithholdingLimit = defineQuery<{ readonly date: string }, WithholdingLimitDto | null>(
  'base.get-withholding-limit.v1'
)
/** Yeniden eskiye sınırlar */
export const ListWithholdingLimits = defineQuery<Record<string, never>, WithholdingLimitDto[]>(
  'base.list-withholding-limits.v1'
)
/** İzin: base.tax.manage. Aynı tarihli sınır varsa tutarı güncellenir; kayıtlı belgeler değişmez. */
export const SetWithholdingLimit = defineCommand<WithholdingLimitDto, WithholdingLimitDto>(
  'base.set-withholding-limit.v1'
)
/** `date` verilirse yalnızca o gün geçerli olan vergiler döner. */
export const ListTaxes = defineQuery<
  { readonly type?: TaxType; readonly date?: string; readonly includeInactive?: boolean },
  TaxDto[]
>('base.list-taxes.v1')
export const GetTax = defineQuery<{ readonly id: string }, TaxDto>('base.get-tax.v1')
/**
 * Belge tarihine göre uygulanacak vergiler (base sözleşmesi ResolveTaxes). Verilen her vergi
 * kimliği, oran geçmişindeki (eski ↔ yeni oran zinciri) o tarihte geçerli sürüme çevrilir ve
 * yönle (satış/alış) uyumu denetlenir. Ör. ürünün KDV %20'si, 2023-07-09 tarihli belgede KDV %18 olur.
 */
export const ResolveTaxes = defineQuery<
  { readonly taxIds: readonly string[]; readonly date: string; readonly direction: 'sale' | 'purchase' },
  TaxDto[]
>('base.resolve-taxes.v1')

export const ListPaymentTerms = defineQuery<{ readonly includeInactive?: boolean }, PaymentTermDto[]>(
  'base.list-payment-terms.v1'
)
export const GetPaymentTerm = defineQuery<{ readonly id: string }, PaymentTermDto>('base.get-payment-term.v1')
/** Belge tutarını ödeme koşuluna göre vadelere böler; parçaların toplamı tutara eşittir. */
export const ComputePaymentSchedule = defineQuery<
  { readonly termId: string; readonly date: string; readonly amount: string; readonly currency: string },
  Array<{ readonly dueDate: string; readonly amount: string; readonly percent: string }>
>('base.compute-payment-schedule.v1')

export const ListIncoterms = defineQuery<Record<string, never>, IncotermDto[]>('base.list-incoterms.v1')

// --- Komutlar -------------------------------------------------------------------------------

export const UpdateCurrency = defineCommand<
  {
    readonly code: string
    readonly version: number
    readonly name?: string
    readonly symbol?: string
    readonly isActive?: boolean
  },
  CurrencyDto
>('base.update-currency.v1')
/** Elle kur girer veya düzeltir; aynı gün ve türdeki TCMB kurunun önüne geçer, onu silmez. */
export const SetCurrencyRate = defineCommand<
  { readonly currencyCode: string; readonly date: string; readonly type: RateType; readonly rate: string },
  CurrencyRateDto
>('base.set-currency-rate.v1')
export const DeleteManualCurrencyRate = defineCommand<
  { readonly currencyCode: string; readonly date: string; readonly type: RateType },
  { readonly deleted: boolean }
>('base.delete-manual-currency-rate.v1')
/** TCMB bülteninden okunan kurları yazar (zamanlanmış iş kullanır). Aynı gün yeniden alınırsa günceller. */
export const ImportCurrencyRates = defineCommand<
  { readonly date: string; readonly rates: readonly TcmbRateInput[] },
  { readonly date: string; readonly currencies: readonly string[]; readonly written: number }
>('base.import-currency-rates.v1')
/** TCMB kurlarını almak için arka plan işini kuyruğa alır. `date` verilmezse bugünün bülteni. */
export const RequestCurrencyRateImport = defineCommand<{ readonly date?: string }, { readonly queued: true }>(
  'base.request-currency-rate-import.v1'
)

export const CreateTax = defineCommand<TaxInput, TaxDto>('base.create-tax.v1')
/** Oran ve tür değişmez; ad, kodlar, bitiş tarihi ve durum değişebilir. */
export const UpdateTax = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly name?: string
    readonly scope?: TaxScope
    readonly gibCode?: string
    readonly exemptionCode?: string
    readonly withholdingCode?: string
    readonly validTo?: string
    readonly isActive?: boolean
  },
  TaxDto
>('base.update-tax.v1')
/**
 * Oran değişikliği (iş kuralı 6): mevcut kaydın geçerliliği `validFrom`'dan bir gün önce biter,
 * aynı ad ve kodlarla yeni oranlı bir kayıt açılır. Eski belgeler eski kayda bağlı kalır.
 */
export const ChangeTaxRate = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly rateNumerator: number
    readonly rateDenominator: number
    readonly validFrom: string
    readonly name?: string
  },
  TaxDto
>('base.change-tax-rate.v1')

export const CreatePaymentTerm = defineCommand<PaymentTermInput, PaymentTermDto>('base.create-payment-term.v1')
export const UpdatePaymentTerm = defineCommand<
  PaymentTermInput & { readonly id: string; readonly version: number },
  PaymentTermDto
>('base.update-payment-term.v1')
