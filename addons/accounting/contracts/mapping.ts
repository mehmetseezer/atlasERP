/** Hesap belirleme kuralı sözleşmeleri (Modül Kitapçığı accounting, iş kuralları 4 ve 5). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type MappingConditionDto = 'partnerGroup' | 'category' | 'tax' | 'currency' | 'costCenter'

export interface MappingRuleInput {
  /** Satırın hesap rolü, ör. `sales_goods`, `vat_output`, `customer` */
  readonly accountRole: string
  /** Boş: rolün geçtiği bütün olaylar */
  readonly eventType?: string
  readonly accountCode: string
  /** Alt gruplardaki cariler de girer */
  readonly partnerGroupId?: string
  /** Alt kategorilerdeki ürünler de girer */
  readonly productCategoryId?: string
  readonly taxId?: string
  readonly currencyCode?: string
  /** Alt merkezler de girer; yalnızca ücret ve amortisman gideri rollerinde */
  readonly costCenterId?: string
  /** Büyük olan önce; eşitse koşulu çok olan kural geçerlidir. Varsayılan 0 */
  readonly priority?: number
  readonly isActive?: boolean
}

export interface MappingRuleDto {
  readonly id: string
  readonly accountRole: string
  readonly roleLabel: string
  readonly eventType: string
  readonly accountId: string
  readonly accountCode: string
  readonly accountName: string
  readonly partnerGroupId: string | null
  readonly productCategoryId: string | null
  readonly taxId: string | null
  readonly currencyCode: string | null
  readonly costCenterId: string | null
  readonly priority: number
  readonly isActive: boolean
  /** 7. sınıf hesapta kuralın geçerli olduğu maliyet seçeneği */
  readonly costSet: '7A' | '7B' | ''
  /** Hesap artık kayıt alamıyorsa gerekçesi */
  readonly accountProblem: string
  readonly version: number
}

type Named = { readonly id: string; readonly name: string }
export interface MappingLookupsDto {
  readonly roles: ReadonlyArray<{
    readonly role: string
    readonly label: string
    readonly events: readonly string[]
    readonly conditions: readonly MappingConditionDto[]
    /** Etkin ve koşulsuz bir kuralı var mı */
    readonly covered: boolean
  }>
  readonly accounts: ReadonlyArray<{ readonly code: string; readonly name: string }>
  /** İlgili kaydı görme izni yoksa liste boştur */
  readonly partnerGroups: readonly Named[]
  readonly categories: readonly Named[]
  readonly taxes: readonly Named[]
  readonly currencies: readonly string[]
  readonly costCenters: readonly Named[]
}

/** İzin: accounting.mapping.manage */
export const ListMappingRules = defineQuery<Record<string, never>, MappingRuleDto[]>('accounting.list-mapping-rules.v1')
export const GetMappingLookups = defineQuery<Record<string, never>, MappingLookupsDto>(
  'accounting.get-mapping-lookups.v1'
)
export const CreateMappingRule = defineCommand<MappingRuleInput, MappingRuleDto>('accounting.create-mapping-rule.v1')
export const UpdateMappingRule = defineCommand<
  MappingRuleInput & { readonly id: string; readonly version: number },
  MappingRuleDto
>('accounting.update-mapping-rule.v1')
export const DeleteMappingRule = defineCommand<{ readonly id: string }, void>('accounting.delete-mapping-rule.v1')
/** Koşulsuz kuralı olmayan rollere varsayılan kuralı ekler; eklenen sayısını döner. */
export const LoadDefaultMappingRules = defineCommand<Record<string, never>, { readonly added: number }>(
  'accounting.load-default-mapping-rules.v1'
)
