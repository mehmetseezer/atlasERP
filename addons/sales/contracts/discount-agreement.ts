/** İskonto anlaşmaları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Müşteri kapsamı seçenekleri */
export const DiscountAgreementCustomerScopeOptions = translated([
  { value: 'all', label: 'Tüm müşteriler' },
  { value: 'group', label: 'Müşteri grubu' },
  { value: 'customer', label: 'Müşteri' },
] as const)
export type DiscountAgreementCustomerScope = (typeof DiscountAgreementCustomerScopeOptions)[number]['value']

/** Ürün kapsamı seçenekleri */
export const DiscountAgreementProductScopeOptions = translated([
  { value: 'all', label: 'Tüm ürünler' },
  { value: 'category', label: 'Kategori' },
  { value: 'product', label: 'Ürün' },
] as const)
export type DiscountAgreementProductScope = (typeof DiscountAgreementProductScopeOptions)[number]['value']

export interface DiscountAgreementDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly customerScope: DiscountAgreementCustomerScope
  readonly partnerGroupId: string | null
  readonly customerId: string | null
  readonly productScope: DiscountAgreementProductScope
  readonly categoryId: string | null
  readonly variantId: string | null
  readonly percent: string
  readonly minQty: string | null
  readonly minAmount: string | null
  readonly validFrom: string | null
  readonly validTo: string | null
  readonly stackable: boolean
  readonly active: boolean
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DiscountAgreementInput {
  readonly code: string
  readonly name: string
  readonly customerScope: DiscountAgreementCustomerScope
  readonly partnerGroupId?: string
  readonly customerId?: string
  readonly productScope: DiscountAgreementProductScope
  readonly categoryId?: string
  readonly variantId?: string
  readonly percent: string
  readonly minQty?: string
  readonly minAmount?: string
  readonly validFrom?: string
  readonly validTo?: string
  readonly stackable?: boolean
  readonly active?: boolean
  readonly notes?: string
}

/** İzin: sales.discount-agreement.read */
export const ListDiscountAgreements = defineQuery<Record<string, never>, DiscountAgreementDto[]>('sales.list-discount-agreements.v1')
/** İzin: sales.discount-agreement.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageDiscountAgreements = defineQuery<{ readonly grid: PageRequest }, PageResult<DiscountAgreementDto>>('sales.page-discount-agreements.v1')
/** İzin: sales.discount-agreement.read */
export const GetDiscountAgreement = defineQuery<{ readonly id: string }, DiscountAgreementDto>('sales.get-discount-agreement.v1')
/** İzin: sales.discount-agreement.create */
export const CreateDiscountAgreement = defineCommand<DiscountAgreementInput, DiscountAgreementDto>('sales.create-discount-agreement.v1')
/** İzin: sales.discount-agreement.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateDiscountAgreement = defineCommand<
  DiscountAgreementInput & { readonly id: string; readonly version: number },
  DiscountAgreementDto
>('sales.update-discount-agreement.v1')
/** İzin: sales.discount-agreement.delete */
export const DeleteDiscountAgreement = defineCommand<{ readonly id: string }, void>('sales.delete-discount-agreement.v1')
/** İzin: sales.discount-agreement.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListDiscountAgreementLinkChoices = defineQuery<
  { readonly source: 'contactsPartnerGroup' | 'contactsPartner' | 'productCategory' | 'productVariant' },
  Array<{ readonly value: string; readonly label: string }>
>('sales.list-discount-agreement-link-choices.v1')
