/**
 * Genel ana veri sözleşmeleri (Base, "Genel ana veri" ve "Sözleşmeler"). Diğer modüller ülke,
 * il, ilçe, vergi dairesi, banka ve ölçü birimlerini yalnızca bu sorgular üzerinden okur.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface CountryDto {
  /** ISO 3166-1 alpha-2 */
  readonly code: string
  readonly alpha3: string
  readonly numericCode: string
  readonly name: string
}

export interface CityDto {
  /** ISO 3166-2 (TR-34) */
  readonly code: string
  readonly countryCode: string
  readonly plateCode: string
  readonly name: string
}

export interface DistrictDto {
  readonly id: string
  readonly cityCode: string
  readonly name: string
}

export interface TaxOfficeDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly cityCode: string
  readonly cityName: string
  readonly isActive: boolean
  readonly version: number
}

export interface TaxOfficeInput {
  readonly code: string
  readonly name: string
  readonly cityCode?: string
  readonly isActive?: boolean
}

export interface BankDto {
  readonly id: string
  readonly eftCode: string
  readonly name: string
  readonly swift: string
  readonly isActive: boolean
  readonly version: number
}

export interface BankInput {
  readonly eftCode: string
  readonly name: string
  readonly swift?: string
  readonly isActive?: boolean
}

export interface UomCategoryDto {
  readonly code: string
  readonly name: string
  /** false: kategori içindeki birimler arasında genel çevrim yapılmaz (ambalaj, dönem). */
  readonly isConvertible: boolean
}

export interface UomDto {
  /** UN/ECE Recommendation 20 kodu (e-Fatura birim kodu) */
  readonly code: string
  readonly categoryCode: string
  readonly categoryName: string
  readonly name: string
  readonly symbol: string
  /** 1 birim = numerator / denominator referans birim */
  readonly factor: { readonly numerator: number; readonly denominator: number }
  readonly isReference: boolean
  /** Ondalık basamak sayısı */
  readonly rounding: number
  readonly isActive: boolean
  readonly version: number
}

export interface UomInput {
  readonly code: string
  readonly categoryCode: string
  readonly name: string
  readonly symbol?: string
  readonly factorNumerator: number
  readonly factorDenominator: number
  readonly rounding?: number
}

export interface UomUpdateInput {
  readonly code: string
  readonly version: number
  readonly name?: string
  readonly symbol?: string
  readonly rounding?: number
  readonly isActive?: boolean
}

export const ListCountries = defineQuery<Record<string, never>, CountryDto[]>('base.list-countries.v1')
export const ListCities = defineQuery<{ readonly countryCode?: string }, CityDto[]>('base.list-cities.v1')
export const ListDistricts = defineQuery<{ readonly cityCode: string }, DistrictDto[]>('base.list-districts.v1')
export const ListTaxOffices = defineQuery<
  { readonly cityCode?: string; readonly includeInactive?: boolean },
  TaxOfficeDto[]
>('base.list-tax-offices.v1')
/** Başka modülün kaydına bağlanan vergi dairesi: pasif olan da okunur. */
export const GetTaxOffice = defineQuery<{ readonly id: string }, TaxOfficeDto>('base.get-tax-office.v1')
export const ListBanks = defineQuery<{ readonly includeInactive?: boolean }, BankDto[]>('base.list-banks.v1')
export const ListUomCategories = defineQuery<Record<string, never>, UomCategoryDto[]>('base.list-uom-categories.v1')
export const ListUoms = defineQuery<{ readonly categoryCode?: string; readonly includeInactive?: boolean }, UomDto[]>(
  'base.list-uoms.v1'
)
export const GetUom = defineQuery<{ readonly code: string }, UomDto>('base.get-uom.v1')
/** Aynı kategorideki birimler arasında çevrim; sonuç hedef birimin ondalık basamağına yuvarlanır. */
export const ConvertQuantity = defineQuery<
  { readonly quantity: string; readonly from: string; readonly to: string },
  { readonly quantity: string; readonly unit: string; readonly scale: number }
>('base.convert-quantity.v1')

export const CreateTaxOffice = defineCommand<TaxOfficeInput, TaxOfficeDto>('base.create-tax-office.v1')
export const UpdateTaxOffice = defineCommand<
  TaxOfficeInput & { readonly id: string; readonly version: number },
  TaxOfficeDto
>('base.update-tax-office.v1')
export const CreateBank = defineCommand<BankInput, BankDto>('base.create-bank.v1')
export const UpdateBank = defineCommand<BankInput & { readonly id: string; readonly version: number }, BankDto>(
  'base.update-bank.v1'
)
export const CreateUom = defineCommand<UomInput, UomDto>('base.create-uom.v1')
/** Birimin oranı ve kategorisi oluşturulduktan sonra değişmez; yalnızca ad, simge, basamak ve durum değişir. */
export const UpdateUom = defineCommand<UomUpdateInput, UomDto>('base.update-uom.v1')
