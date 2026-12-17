import type { RegisterContext } from '@atlas/sdk'
import type {
  BankRow,
  CityRow,
  CountryRow,
  DistrictRow,
  MasterDataTables,
  TaxOfficeRow,
  UomCategoryRow,
  UomRow,
} from '../../application/ports/master-data-store.ts'

export function masterDataTables(data: RegisterContext['data']): MasterDataTables {
  return {
    countries: data.table<CountryRow>('base_countries'),
    cities: data.table<CityRow>('base_cities'),
    districts: data.table<DistrictRow>('base_districts'),
    taxOffices: data.table<TaxOfficeRow>('base_tax_offices'),
    banks: data.table<BankRow>('base_banks'),
    uomCategories: data.table<UomCategoryRow>('base_uom_categories'),
    uoms: data.table<UomRow>('base_uoms'),
  }
}
