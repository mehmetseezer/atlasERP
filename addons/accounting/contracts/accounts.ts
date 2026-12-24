/** Hesap planı sözleşmeleri (Modül Kitapçığı accounting, "Varlıklar"). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface AccountDto {
  readonly id: string
  /** 1 sınıf, 10 grup, 100 ana hesap, 100.01 alt hesap */
  readonly code: string
  readonly name: string
  readonly parentId: string | null
  readonly level: number
  readonly type: 'asset' | 'liability' | 'equity' | 'income' | 'expense' | 'cost' | 'memo'
  readonly normalBalance: 'debit' | 'credit'
  /** Yalnızca alt hesabı olmayan ana ve alt hesaplar kayıt alır */
  readonly isPostable: boolean
  /** Tek Düzen Hesap Planı'ndan gelir; silinemez */
  readonly isSystem: boolean
  readonly requiresPartner: boolean
  readonly requiresCostCenter: boolean
  readonly currencyCode: string | null
  readonly isActive: boolean
  readonly version: number
}

export interface AccountInput {
  readonly name: string
  readonly requiresPartner?: boolean
  readonly requiresCostCenter?: boolean
  /** Boş: yerel para ve bütün dövizler */
  readonly currencyCode?: string
  readonly isActive?: boolean
}

export const ListAccounts = defineQuery<
  { readonly postableOnly?: boolean; readonly includeInactive?: boolean },
  AccountDto[]
>('accounting.list-accounts.v1')
export const GetAccount = defineQuery<{ readonly id: string }, AccountDto & { readonly hasEntries: boolean }>(
  'accounting.get-account.v1'
)
/** Üst hesap koddan bulunur; tür ve normal bakiye üst hesaptan gelir. */
export const CreateAccount = defineCommand<AccountInput & { readonly code: string }, AccountDto>(
  'accounting.create-account.v1'
)
export const UpdateAccount = defineCommand<
  AccountInput & { readonly id: string; readonly version: number },
  AccountDto
>('accounting.update-account.v1')
export const DeleteAccount = defineCommand<{ readonly id: string }, void>('accounting.delete-account.v1')
