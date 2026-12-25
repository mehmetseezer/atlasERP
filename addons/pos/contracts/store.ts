/** Mağazalar sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, definePanelSlot, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface StoreDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly warehouseId: string
  readonly pricelistId: string
  readonly customerId: string
  readonly managerId: string | null
  readonly technicalUserId: string | null
  readonly address: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface StoreInput {
  readonly code: string
  readonly name: string
  readonly warehouseId: string
  readonly pricelistId: string
  readonly customerId: string
  readonly managerId?: string
  readonly technicalUserId?: string
  readonly address?: string
  readonly active?: boolean
}

/** İzin: pos.store.read */
export const ListStores = defineQuery<Record<string, never>, StoreDto[]>('pos.list-stores.v1')
/** İzin: pos.store.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageStores = defineQuery<{ readonly grid: PageRequest }, PageResult<StoreDto>>('pos.page-stores.v1')
/** İzin: pos.store.read */
export const GetStore = defineQuery<{ readonly id: string }, StoreDto>('pos.get-store.v1')
/** İzin: pos.store.create */
export const CreateStore = defineCommand<StoreInput, StoreDto>('pos.create-store.v1')
/** İzin: pos.store.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateStore = defineCommand<
  StoreInput & { readonly id: string; readonly version: number },
  StoreDto
>('pos.update-store.v1')
/** İzin: pos.store.delete */
export const DeleteStore = defineCommand<{ readonly id: string }, void>('pos.delete-store.v1')
/** İzin: pos.store.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListStoreLinkChoices = defineQuery<
  { readonly source: 'stockWarehouse' | 'productPricelist' | 'contactsPartner' | 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('pos.list-store-link-choices.v1')
/** Mağaza ekranında başka modüllerin paneli. */
export const StorePanel = definePanelSlot<{ readonly storeId: string }>(
  'pos.store-panel'
)
