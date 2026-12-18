/**
 * base ana verisine bağlantı noktası (ülke, il, ilçe, vergi dairesi, para birimi, ödeme ve
 * teslim koşulu, banka). Uygulaması infrastructure/adapters/base-references.ts içindedir.
 */
export interface ReferenceData {
  country(code: string): Promise<boolean>
  city(code: string, countryCode: string): Promise<boolean>
  district(id: string, cityCode: string): Promise<boolean>
  taxOffice(id: string): Promise<boolean>
  currency(code: string): Promise<boolean>
  paymentTerm(id: string): Promise<boolean>
  incoterm(code: string): Promise<boolean>
  bank(id: string): Promise<boolean>
  user(id: string): Promise<boolean>
  lists: ReferenceLists
}

export interface ReferenceLists {
  countries(): Promise<Array<{ code: string; name: string }>>
  cities(countryCode: string): Promise<Array<{ code: string; name: string; plateCode: string }>>
  districts(cityCode: string): Promise<Array<{ id: string; name: string }>>
  taxOffices(): Promise<Array<{ id: string; code: string; name: string; cityName: string }>>
  currencies(): Promise<Array<{ code: string; name: string }>>
  paymentTerms(): Promise<Array<{ id: string; name: string; summary: string }>>
  incoterms(): Promise<Array<{ code: string; name: string }>>
  banks(includeInactive: boolean): Promise<Array<{ id: string; name: string; eftCode: string }>>
  /** Şirketin etkin kullanıcıları (satış temsilcisi seçimi). */
  users(): Promise<Array<{ id: string; name: string }>>
}
