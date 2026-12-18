/**
 * contacts sözleşmeleri (Modül Kitapçığı contacts, "Sözleşmeler"). Diğer modüller cariye
 * yalnızca bu sorgu, komut ve olaylarla erişir.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type PartnerKindDto = 'company' | 'person'
export type PartnerRoleDto = 'customer' | 'supplier' | 'prospect'
export type RiskStatusDto = 'normal' | 'watch' | 'blocked'
export type AddressTypeDto = 'invoice' | 'delivery' | 'head_office' | 'branch' | 'other'
export type PersonRoleDto = 'purchasing' | 'accounting' | 'logistics' | 'management'

export interface PartnerSummaryDto {
  readonly id: string
  readonly code: string
  readonly kind: PartnerKindDto
  readonly name: string
  readonly roles: readonly PartnerRoleDto[]
  /** VKN, yoksa TCKN, yoksa yabancı vergi no */
  readonly taxId: string
  readonly countryCode: string
  readonly cityCode: string
  readonly phone: string
  readonly email: string
  readonly groupId: string | null
  readonly riskStatus: RiskStatusDto
  readonly isActive: boolean
}

export interface PartnerDto {
  readonly id: string
  readonly code: string
  readonly kind: PartnerKindDto
  readonly name: string
  readonly shortName: string
  readonly taxNumber: string
  readonly nationalId: string
  readonly taxOfficeId: string | null
  readonly foreignTaxId: string
  readonly countryCode: string
  readonly roles: readonly PartnerRoleDto[]
  readonly groupId: string | null
  readonly salesRepUserId: string | null
  readonly currencyCode: string | null
  readonly paymentTermCustomerId: string | null
  readonly paymentTermSupplierId: string | null
  readonly incoterm: string | null
  readonly riskStatus: RiskStatusDto
  readonly email: string
  readonly phone: string
  readonly website: string
  readonly mersisNo: string
  readonly notes: string
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AddressDto {
  readonly id: string
  readonly partnerId: string
  readonly type: AddressTypeDto
  readonly name: string
  readonly line1: string
  readonly line2: string
  readonly districtId: string | null
  readonly cityCode: string | null
  readonly postalCode: string
  readonly countryCode: string
  readonly isDefault: boolean
  readonly deliveryNotes: string
}

export interface PersonDto {
  readonly id: string
  readonly partnerId: string
  readonly name: string
  readonly title: string
  readonly department: string
  readonly email: string
  readonly phone: string
  readonly mobile: string
  readonly isPrimary: boolean
  readonly roles: readonly PersonRoleDto[]
}

export interface BankAccountDto {
  readonly id: string
  readonly partnerId: string
  readonly bankId: string | null
  readonly branchName: string
  readonly iban: string
  readonly accountNo: string
  readonly currencyCode: string
  readonly isDefault: boolean
}

export interface PartnerDetailDto extends PartnerDto {
  readonly addresses: readonly AddressDto[]
  readonly people: readonly PersonDto[]
  readonly bankAccounts: readonly BankAccountDto[]
  /** Kartta gösterilen eksik bilgi uyarıları */
  readonly missingInfo: readonly string[]
}

export interface PartnerInput {
  /** Boşsa CR-{sıra:6} serisinden verilir */
  readonly code?: string
  readonly kind: PartnerKindDto
  readonly name: string
  readonly shortName?: string
  readonly countryCode: string
  readonly taxNumber?: string
  readonly nationalId?: string
  readonly taxOfficeId?: string
  readonly foreignTaxId?: string
  readonly roles: readonly PartnerRoleDto[]
  readonly groupId?: string
  readonly currencyCode?: string
  readonly paymentTermCustomerId?: string
  readonly paymentTermSupplierId?: string
  readonly incoterm?: string
  readonly email?: string
  readonly phone?: string
  readonly website?: string
  readonly mersisNo?: string
  readonly notes?: string
  readonly isActive?: boolean
}

export interface PartnerTaxProfileDto {
  readonly kind: PartnerKindDto
  readonly countryCode: string
  readonly taxNumber: string
  readonly nationalId: string
  readonly taxOfficeId: string | null
  readonly foreignTaxId: string
}

export interface AddressInput {
  readonly partnerId: string
  /** Boşsa yeni adres */
  readonly id?: string
  readonly type: AddressTypeDto
  readonly name?: string
  readonly line1: string
  readonly line2?: string
  readonly cityCode?: string
  readonly districtId?: string
  readonly postalCode?: string
  readonly countryCode: string
  readonly isDefault?: boolean
  readonly deliveryNotes?: string
}

export interface PersonInput {
  readonly partnerId: string
  readonly id?: string
  readonly name: string
  readonly title?: string
  readonly department?: string
  readonly email?: string
  readonly phone?: string
  readonly mobile?: string
  readonly isPrimary?: boolean
  readonly roles?: readonly PersonRoleDto[]
}

export interface BankAccountInput {
  readonly partnerId: string
  readonly id?: string
  readonly bankId?: string
  readonly branchName?: string
  readonly iban: string
  readonly accountNo?: string
  readonly currencyCode: string
  readonly isDefault?: boolean
}

export interface PartnerGroupDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly parentId: string | null
  readonly partnerCount: number
  readonly version: number
}

export interface PartnerGroupInput {
  readonly code: string
  readonly name: string
  readonly parentId?: string
}

export const ListPartners = defineQuery<
  { readonly role?: PartnerRoleDto; readonly includeInactive?: boolean },
  PartnerSummaryDto[]
>('contacts.list-partners.v1')
export const GetPartner = defineQuery<{ readonly id: string }, PartnerDetailDto>('contacts.get-partner.v1')
/** Lookup: kod veya unvanı metinle başlayan etkin cariler (kural 8: pasif cari seçilemez) */
export const FindPartners = defineQuery<
  { readonly text: string; readonly role?: PartnerRoleDto; readonly limit?: number },
  PartnerSummaryDto[]
>('contacts.find-partners.v1')
export const GetPartnerAddresses = defineQuery<{ readonly id: string; readonly type?: AddressTypeDto }, AddressDto[]>(
  'contacts.get-partner-addresses.v1'
)
export const GetPartnerTaxProfile = defineQuery<{ readonly id: string }, PartnerTaxProfileDto>(
  'contacts.get-partner-tax-profile.v1'
)
export const ListPartnerGroups = defineQuery<Record<string, never>, PartnerGroupDto[]>(
  'contacts.list-partner-groups.v1'
)

export const CreatePartner = defineCommand<PartnerInput, PartnerDto>('contacts.create-partner.v1')
export const UpdatePartner = defineCommand<
  PartnerInput & { readonly id: string; readonly version: number },
  PartnerDto
>('contacts.update-partner.v1')
export const SavePartnerAddress = defineCommand<AddressInput, AddressDto>('contacts.save-partner-address.v1')
export const RemovePartnerAddress = defineCommand<{ readonly partnerId: string; readonly id: string }, void>(
  'contacts.remove-partner-address.v1'
)
export const SavePartnerPerson = defineCommand<PersonInput, PersonDto>('contacts.save-partner-person.v1')
export const RemovePartnerPerson = defineCommand<{ readonly partnerId: string; readonly id: string }, void>(
  'contacts.remove-partner-person.v1'
)
export const SavePartnerBankAccount = defineCommand<BankAccountInput, BankAccountDto>(
  'contacts.save-partner-bank-account.v1'
)
export const RemovePartnerBankAccount = defineCommand<{ readonly partnerId: string; readonly id: string }, void>(
  'contacts.remove-partner-bank-account.v1'
)
export const CreatePartnerGroup = defineCommand<PartnerGroupInput, PartnerGroupDto>('contacts.create-partner-group.v1')
export const UpdatePartnerGroup = defineCommand<
  PartnerGroupInput & { readonly id: string; readonly version: number },
  PartnerGroupDto
>('contacts.update-partner-group.v1')

export type LookupSet =
  'countries' | 'cities' | 'districts' | 'taxOffices' | 'currencies' | 'paymentTerms' | 'incoterms' | 'banks'

/** Cari ekranlarının seçim listeleri (base ana verisi); istenmeyen kümeler boş döner. */
export interface PartnerLookupsDto {
  readonly countries: ReadonlyArray<{ code: string; name: string }>
  readonly cities: ReadonlyArray<{ code: string; name: string; plateCode: string }>
  readonly districts: ReadonlyArray<{ id: string; name: string; cityCode: string; cityName: string }>
  readonly taxOffices: ReadonlyArray<{ id: string; code: string; name: string; cityName: string }>
  readonly currencies: ReadonlyArray<{ code: string; name: string }>
  readonly paymentTerms: ReadonlyArray<{ id: string; name: string; summary: string }>
  readonly incoterms: ReadonlyArray<{ code: string; name: string }>
  readonly banks: ReadonlyArray<{ id: string; name: string; eftCode: string }>
}

/** `cityCodes` verilmezse ilçeler bütün Türkiye illeri için döner. */
export const GetPartnerLookups = defineQuery<
  {
    readonly sets: readonly LookupSet[]
    readonly cityCodes?: readonly string[]
    readonly includeInactiveBanks?: boolean
  },
  PartnerLookupsDto
>('contacts.get-partner-lookups.v1')
