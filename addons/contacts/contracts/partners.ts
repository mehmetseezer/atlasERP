/**
 * contacts sözleşmeleri (Modül Kitapçığı contacts, "Sözleşmeler"). Diğer modüller cariye
 * yalnızca bu sorgu, komut ve olaylarla erişir.
 */
import {
  defineCommand,
  defineDecisionPoint,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
} from '@atlas/sdk'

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
  readonly salesRepUserId: string | null
  readonly riskStatus: RiskStatusDto
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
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
  /** Son risk değişikliğinin gerekçesi */
  readonly riskReason: string
  /** Ondalık metin ("150000.00"); null ise limit tanımsız */
  readonly creditLimit: string | null
  readonly creditLimitCurrency: string | null
  readonly email: string
  readonly phone: string
  readonly website: string
  readonly mersisNo: string
  readonly notes: string
  /** Belirlenmiş alıcı: satış faturasında KDV tevkifatı uygulanır */
  readonly isDesignatedBuyer: boolean
  readonly isActive: boolean
  /** Birleştirildiyse kalan kartın kimliği (kart pasiftir). */
  readonly mergedIntoId: string | null
  /** KVKK anonimleştirme zamanı; doluysa kart salt okunur. */
  readonly anonymizedAt: string | null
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
  readonly segmentIds: readonly string[]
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
  /** Verilmezse güncellemede segmentler değişmez */
  readonly segmentIds?: readonly string[]
  readonly salesRepUserId?: string
  readonly currencyCode?: string
  readonly paymentTermCustomerId?: string
  readonly paymentTermSupplierId?: string
  readonly incoterm?: string
  readonly email?: string
  readonly phone?: string
  readonly website?: string
  readonly mersisNo?: string
  readonly notes?: string
  readonly isDesignatedBuyer?: boolean
  readonly isActive?: boolean
  /** Özel alan değerleri (alan kodu → değer; ADR-0010). Verilirse zorunlu alanlar denetlenir. */
  readonly custom?: Readonly<Record<string, unknown>>
}

export interface PartnerTaxProfileDto {
  readonly kind: PartnerKindDto
  readonly countryCode: string
  readonly taxNumber: string
  readonly nationalId: string
  readonly taxOfficeId: string | null
  readonly foreignTaxId: string
  /** Tevkifat grubu: belirlenmiş alıcı mı */
  readonly isDesignatedBuyer: boolean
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
/** İzin: contacts.partner.read. Liste ekranının bir sayfası, unvana göre */
export const PagePartners = defineQuery<
  { readonly role?: PartnerRoleDto; readonly includeInactive?: boolean; readonly segmentId?: string; readonly groupId?: string; readonly salesRepUserId?: string; readonly grid: PageRequest },
  PageResult<PartnerSummaryDto>
>('contacts.page-partners.v1')
export interface PartnerNameDto {
  readonly id: string
  readonly code: string
  readonly name: string
}
/**
 * İzin: contacts.partner.read. Belge listelerinde cariyi adıyla göstermek (`ids`) ve adı ya da koduyla aramak
 * (`name`, `code`: "ile başlar") için. Bu süzgeçler pasif cariyi de getirir; süzgeçsiz listede yalnızca etkin cariler vardır.
 */
export const ListPartnerNames = defineQuery<
  { readonly roles?: readonly PartnerRoleDto[]; readonly ids?: readonly string[]; readonly name?: string; readonly code?: string },
  PartnerNameDto[]
>('contacts.list-partner-names.v1')
/** Etkin carilerin banka hesapları (ekstre eşleştirme ve ödeme listesi için); `ids` verilirse yalnızca o cariler */
export const ListPartnerBankAccounts = defineQuery<
  { readonly ids?: readonly string[] },
  Array<Pick<BankAccountDto, 'partnerId' | 'iban' | 'currencyCode' | 'isDefault'>>
>('contacts.list-partner-bank-accounts.v1')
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

/** İzin: contacts.partner.read */
export const GetPartnerGroup = defineQuery<{ readonly id: string }, PartnerGroupDto>('contacts.get-partner-group.v1')

export interface ContactMatchDto {
  readonly partnerId: string
  readonly partnerName: string
  /** İletişim kişisi; adres cari kartının kendisindeyse null */
  readonly personId: string | null
  readonly personName: string
}
/**
 * İzin: contacts.partner.read. E-posta adresi tek bir etkin caride geçiyorsa onu verir: önce iletişim kişileri, sonra
 * cari kartı. Adres birden çok caride varsa null döner, çünkü hangisi olduğu bilinemez.
 */
export const FindContactByEmail = defineQuery<{ readonly email: string }, ContactMatchDto | null>('contacts.find-contact-by-email.v1')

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
  'countries' | 'cities' | 'districts' | 'taxOffices' | 'currencies' | 'paymentTerms' | 'incoterms' | 'banks' | 'users'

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
  readonly users: ReadonlyArray<{ id: string; name: string }>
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

/** Kredi limiti ve risk tanımı. Kullanılan tutar `finance`'tan gelir; bu sorgu yalnızca tanımı döner. */
export interface PartnerCreditDto {
  readonly partnerId: string
  readonly code: string
  readonly name: string
  readonly creditLimit: string | null
  readonly currency: string | null
  readonly riskStatus: RiskStatusDto
  readonly riskReason: string
}

export const GetPartnerCredit = defineQuery<{ readonly id: string }, PartnerCreditDto>('contacts.get-partner-credit.v1')

/** Kredi limitini tanımlar ya da kaldırır (`creditLimit` boş). İzin: contacts.partner.risk */
export const SetPartnerCreditLimit = defineCommand<
  { readonly id: string; readonly creditLimit?: string; readonly currency?: string },
  PartnerCreditDto
>('contacts.set-partner-credit-limit.v1')

/** Risk durumunu değiştirir; gerekçe zorunlu, etkinlik akışına yazılır. finance otomatik bloke için de kullanır. */
export const SetPartnerRiskStatus = defineCommand<
  { readonly id: string; readonly status: RiskStatusDto; readonly reason: string },
  PartnerCreditDto
>('contacts.set-partner-risk-status.v1')

/** Cariler çalışma alanı sayıları ve kısa listeleri */
export interface PartnerWorkspaceDto {
  readonly total: number
  readonly counts: {
    readonly newThisMonth: number
    readonly missingInfo: number
    readonly risky: number
    readonly duplicateSuspects: number
  }
  readonly newThisMonth: readonly PartnerSummaryDto[]
  readonly missingInfo: ReadonlyArray<PartnerSummaryDto & { readonly missing: readonly string[] }>
  readonly risky: readonly PartnerSummaryDto[]
  readonly duplicateSuspects: ReadonlyArray<{
    readonly reason: string
    readonly partners: readonly PartnerSummaryDto[]
  }>
}
export const GetPartnerWorkspace = defineQuery<Record<string, never>, PartnerWorkspaceDto>(
  'contacts.get-partner-workspace.v1'
)

/** Dışa aktarma: sütun başlıkları ve satırlar (içe aktarma aynı başlıkları okur). */
export interface PartnerExportDto {
  readonly columns: ReadonlyArray<{ readonly key: string; readonly label: string }>
  readonly rows: ReadonlyArray<Readonly<Record<string, string>>>
}
export const ExportPartners = defineQuery<
  { readonly role?: PartnerRoleDto; readonly includeInactive?: boolean },
  PartnerExportDto
>('contacts.export-partners.v1')

/** İçe aktarma satırı: anahtar dosyadaki başlık (Türkçe ad ya da sütun anahtarı). */
export type PartnerImportRow = Readonly<Record<string, string>>
export interface PartnerImportResultDto {
  readonly created: number
  readonly updated: number
  /** Kodu eşleşen ama değişikliği olmayan satırlar */
  readonly unchanged: number
  /** Hata varsa hiçbir satır yazılmaz; satır numarası başlık satırı 1 olacak şekilde verilir */
  readonly errors: ReadonlyArray<{ readonly row: number; readonly field: string; readonly message: string }>
}
/** En çok 1.000 satır; `dryRun` ile yalnızca denetler. Var olan kod güncellenir, yeni kod açılır. */
export const ImportPartners = defineCommand<
  { readonly rows: readonly PartnerImportRow[]; readonly dryRun?: boolean },
  PartnerImportResultDto
>('contacts.import-partners.v1')

/** Cari ayarları (Modül Kitapçığı contacts, "Ayarlar"). Kod serisi base numara serilerinden yönetilir. */
export interface ContactsSettingsDto {
  readonly requirePhone: boolean
  readonly requireEmail: boolean
  readonly duplicateByName: boolean
  readonly duplicateByPhone: boolean
  readonly duplicateByEmail: boolean
  /** Yeni müşteriye verilen kredi limiti (ondalık metin) */
  readonly defaultCreditLimit: string | null
  readonly defaultCreditCurrency: string | null
  /** Risk aşımında satış davranışı: uyar ya da engelle (sales okur) */
  readonly riskBehavior: 'warn' | 'block'
  /** Risk değişikliği bildirimi alacak kullanıcılar (finans) */
  readonly riskNotifyUserIds: readonly string[]
  /** Mükerrer şüphesinde bildirim alacak sorumlu */
  readonly duplicateOwnerUserId: string | null
  readonly version: number
}
export const GetContactsSettings = defineQuery<Record<string, never>, ContactsSettingsDto>('contacts.get-settings.v1')
export const UpdateContactsSettings = defineCommand<
  Omit<ContactsSettingsDto, 'version' | 'defaultCreditLimit' | 'defaultCreditCurrency' | 'duplicateOwnerUserId'> & {
    readonly version: number
    readonly defaultCreditLimit?: string
    readonly defaultCreditCurrency?: string
    readonly duplicateOwnerUserId?: string
  },
  ContactsSettingsDto
>('contacts.update-settings.v1')

/**
 * Cari kartını siler (adres, kişi ve banka hesaplarıyla). Belgesi olan cari silinemez: belge
 * tutan modüller `PartnerDeleteCheck` karar noktasına "hayır" katkısı yapar.
 */
export const DeletePartner = defineCommand<{ readonly id: string }, void>('contacts.delete-partner.v1')
export const PartnerDeleteCheck = defineDecisionPoint<{ readonly partnerId: string }>('contacts.partner-delete')

/**
 * Mükerrer carileri birleştirir (iş kuralı 7, kabul kriteri 4): `mergeId` kartı pasife alınır ve
 * `keepId` kartına bağlanır; geçmiş belgeler kendi kimliğini korur. Birleşen kartın açık belgesi
 * varsa tutan modül `PartnerMergeCheck` noktasına "hayır" der ve birleştirme reddedilir.
 */
export const MergePartners = defineCommand<
  { readonly keepId: string; readonly mergeId: string; readonly reason?: string },
  PartnerDto
>('contacts.merge-partners.v1')
export const PartnerMergeCheck = defineDecisionPoint<{ readonly partnerId: string; readonly intoPartnerId: string }>(
  'contacts.partner-merge'
)

/**
 * KVKK anonimleştirme (iş kuralı 9, kabul kriteri 6): yalnızca gerçek kişi kartı. Ad "Anonim kişi
 * #<kod>" olur; telefon, e-posta, web, adres satırları ve iletişim kişileri silinir; TCKN/VKN
 * yasal saklama için maskelenir. Geri alınamaz. Belgeler açılmaya devam eder.
 */
export const AnonymizePartner = defineCommand<{ readonly id: string; readonly reason: string }, PartnerDto>(
  'contacts.anonymize-partner.v1'
)

/** Cari kartının "Ek bilgiler" bölümü: etkin özel alan tanımları ve (id verilirse) kartın değerleri. */
export const GetPartnerCustomFields = defineQuery<
  { readonly id?: string },
  { definitions: CustomFieldDefinition[]; values: CustomFieldValues }
>('contacts.get-partner-custom-fields.v1')
