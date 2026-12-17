import type { ScopedTable } from '@atlas/sdk'

/** Genel ana veri tabloları (0002_create_master_data.sql). Hepsi global kapsamlıdır. */

export type CountryRow = {
  code: string
  alpha3: string
  numeric_code: string
  name: string
  is_active: number
}

export type CityRow = {
  code: string
  country_code: string
  plate_code: string
  name: string
  is_active: number
}

export type DistrictRow = {
  id: string
  city_code: string
  name: string
  is_active: number
}

export type TaxOfficeRow = {
  id: string
  code: string
  name: string
  city_code: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type BankRow = {
  id: string
  eft_code: string
  name: string
  swift: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type UomCategoryRow = {
  code: string
  name: string
  sequence: number
  is_convertible: number
}

export type UomRow = {
  code: string
  category_code: string
  name: string
  symbol: string
  factor_numerator: number
  factor_denominator: number
  is_reference: number
  rounding: number
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export interface MasterDataTables {
  readonly countries: ScopedTable<CountryRow>
  readonly cities: ScopedTable<CityRow>
  readonly districts: ScopedTable<DistrictRow>
  readonly taxOffices: ScopedTable<TaxOfficeRow>
  readonly banks: ScopedTable<BankRow>
  readonly uomCategories: ScopedTable<UomCategoryRow>
  readonly uoms: ScopedTable<UomRow>
}
