/** Kasiyer yetkileri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Yetki seçenekleri */
export const CashierRoleOptions = translated([
  { value: 'cashier', label: 'Kasiyer' },
  { value: 'manager', label: 'Yönetici (PIN ile onaylar)' },
] as const)
export type CashierRole = (typeof CashierRoleOptions)[number]['value']

export interface CashierDto {
  readonly id: string
  readonly storeId: string
  readonly userId: string
  readonly role: CashierRole
  readonly discountLimit: string | null
  readonly hasPin: boolean
  /** Kullanıcının adı */
  readonly userName: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CashierInput {
  readonly storeId: string
  readonly userId: string
  readonly role: CashierRole
  readonly discountLimit?: string
}

/** İzin: pos.cashier.read */
export const ListCashiers = defineQuery<Record<string, never>, CashierDto[]>('pos.list-cashiers.v1')
/** İzin: pos.cashier.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCashiers = defineQuery<{ readonly grid: PageRequest }, PageResult<CashierDto>>('pos.page-cashiers.v1')
/** İzin: pos.cashier.read */
export const GetCashier = defineQuery<{ readonly id: string }, CashierDto>('pos.get-cashier.v1')
/** İzin: pos.cashier.create */
export const CreateCashier = defineCommand<CashierInput, CashierDto>('pos.create-cashier.v1')
/** İzin: pos.cashier.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCashier = defineCommand<
  CashierInput & { readonly id: string; readonly version: number },
  CashierDto
>('pos.update-cashier.v1')
/** İzin: pos.cashier.delete */
export const DeleteCashier = defineCommand<{ readonly id: string }, void>('pos.delete-cashier.v1')
/** İzin: pos.cashier.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListCashierLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('pos.list-cashier-link-choices.v1')
