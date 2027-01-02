/** Depo sözleşmeleri (iskelet: atlas make:entity; Modül Kitapçığı stock, "Varlıklar"). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type WarehouseType = 'main' | 'store' | 'transit' | 'consignment'

export interface WarehouseDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly type: WarehouseType
  readonly address: string
  readonly deliverySteps: number
  readonly receiptSteps: number
  /** Deponun ana iç lokasyonu: kabul hedefi, sevk kaynağı */
  readonly stockLocationId: string
  readonly locationCount: number
  /** Deponun bildirimlerini alan kullanıcı */
  readonly managerUserId: string | null
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface WarehouseInput {
  readonly code: string
  readonly name: string
  readonly type: WarehouseType
  readonly address?: string
  readonly deliverySteps?: number
  readonly receiptSteps?: number
  /** Verilmezse güncellemede korunur; boş metin kaldırır */
  readonly managerUserId?: string
  readonly isActive?: boolean
}

/** İzin: stock.move.read (seçim listeleri ve stok ekranları da kullanır) */
export const ListWarehouses = defineQuery<{ readonly activeOnly?: boolean }, WarehouseDto[]>('stock.list-warehouses.v1')
/** İzin: stock.move.read */
export const GetWarehouse = defineQuery<{ readonly id: string }, WarehouseDto>('stock.get-warehouse.v1')
/** İzin: stock.warehouse.manage. Ana iç lokasyon ve şirketin sanal lokasyonları birlikte açılır. */
export const CreateWarehouse = defineCommand<WarehouseInput, WarehouseDto>('stock.create-warehouse.v1')
/** İzin: stock.warehouse.manage. Kod oluşturulduktan sonra değişmez (lokasyon yolları ona bağlıdır). */
export const UpdateWarehouse = defineCommand<
  WarehouseInput & { readonly id: string; readonly version: number },
  WarehouseDto
>('stock.update-warehouse.v1')
/** İzin: stock.warehouse.manage. Yalnızca ana lokasyondan başka lokasyonu olmayan depo silinir. */
export const DeleteWarehouse = defineCommand<{ readonly id: string }, void>('stock.delete-warehouse.v1')
