/** Okunmuş UBL-TR belgesi: gelen kutusu, önizleme ve PDF aynı modeli kullanır (domain/ubl-reader.ts). */

export interface DocumentPartyDto {
  /** VKN ya da TCKN */
  readonly taxId: string
  readonly name: string
  readonly taxOffice: string
  readonly street: string
  readonly district: string
  readonly city: string
  readonly postalCode: string
  readonly country: string
  readonly phone: string
  readonly email: string
}
export interface DocumentReferenceDto {
  readonly no: string
  readonly date: string
}
export interface DocumentTaxDto {
  /** GİB vergi kodu: "0015" KDV */
  readonly code: string
  readonly name: string
  readonly percent: string
  readonly base: string
  readonly amount: string
  readonly exemptionCode: string
  readonly exemption: string
}
export interface DocumentLineDto {
  /** Belgedeki satır no */
  readonly no: string
  readonly name: string
  readonly description: string
  readonly sellerCode: string
  readonly buyerCode: string
  readonly barcode: string
  readonly qty: string
  readonly uomCode: string
  readonly unitPrice: string
  readonly discount: string
  readonly net: string
  readonly taxes: readonly DocumentTaxDto[]
  readonly withholdings: readonly DocumentTaxDto[]
}
export interface DocumentShipmentDto {
  readonly date: string
  readonly time: string
  readonly plate: string
  readonly trailers: readonly string[]
  readonly drivers: ReadonlyArray<{ readonly name: string; readonly nationalId: string }>
  readonly carrier: { readonly taxId: string; readonly name: string } | null
}
export interface DocumentContentDto {
  readonly kind: 'invoice' | 'despatch'
  readonly number: string
  /** ETTN; küçük harf */
  readonly uuid: string
  readonly profile: string
  readonly type: string
  readonly issueDate: string
  readonly issueTime: string
  readonly dueDate: string
  readonly currency: string
  /** Dövizli belgede 1 birimin TL karşılığı */
  readonly rate: string
  readonly notes: readonly string[]
  readonly orders: readonly DocumentReferenceDto[]
  readonly dispatches: readonly DocumentReferenceDto[]
  /** İade edilen fatura */
  readonly returns: readonly DocumentReferenceDto[]
  readonly supplier: DocumentPartyDto
  readonly customer: DocumentPartyDto
  readonly lines: readonly DocumentLineDto[]
  readonly taxes: readonly DocumentTaxDto[]
  readonly withholdings: readonly DocumentTaxDto[]
  readonly totals: {
    readonly lines: string
    readonly discount: string
    readonly net: string
    readonly total: string
    readonly payable: string
  }
  readonly shipment: DocumentShipmentDto | null
}
