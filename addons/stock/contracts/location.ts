/** Lokasyon sözleşmeleri (iskelet: atlas make:entity; Modül Kitapçığı stock, "Varlıklar"). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type LocationUsage =
  | 'internal'
  | 'supplier'
  | 'customer'
  | 'production'
  | 'scrap'
  | 'inventory_loss'
  | 'transit'
  | 'quarantine'

/** Kullanıcının açabileceği lokasyon türleri; diğerleri sistemin sanal lokasyonlarıdır. */
export const USER_LOCATION_USAGES = ['internal', 'quarantine', 'transit'] as const satisfies readonly LocationUsage[]

export interface LocationDto {
  readonly id: string
  readonly warehouseId: string | null
  readonly warehouseCode: string | null
  readonly parentId: string | null
  readonly code: string
  /** Tam yol kodu: MRK/A/01 */
  readonly path: string
  readonly name: string
  readonly usage: LocationUsage
  /** Sistem lokasyonu (sanal ya da depo kökü): silinemez, türü ve yeri değişmez */
  readonly isSystem: boolean
  readonly isBlocked: boolean
  readonly barcode: string
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface LocationInput {
  readonly warehouseId: string
  /** Boşsa deponun ana lokasyonunun altına açılır */
  readonly parentId?: string
  readonly code: string
  readonly name: string
  readonly usage: (typeof USER_LOCATION_USAGES)[number]
  readonly barcode?: string
  readonly isBlocked?: boolean
  readonly isActive?: boolean
}

export interface LocationFilter {
  readonly warehouseId?: string
  /** internal | virtual | quarantine ...: verilen türler */
  readonly usages?: readonly LocationUsage[]
}

/** İzin: stock.move.read */
export const ListLocations = defineQuery<LocationFilter, LocationDto[]>('stock.list-locations.v1')
/** İzin: stock.move.read */
export const GetLocation = defineQuery<{ readonly id: string }, LocationDto>('stock.get-location.v1')
/** İzin: stock.warehouse.manage */
export const CreateLocation = defineCommand<LocationInput, LocationDto>('stock.create-location.v1')
/**
 * İzin: stock.warehouse.manage. Sistem lokasyonunda yalnızca ad, barkod ve bloke değişir.
 * Depo değiştirilemez; alt lokasyonu olan lokasyonun kodu ve üstü değiştirilemez.
 */
export const UpdateLocation = defineCommand<
  LocationInput & { readonly id: string; readonly version: number },
  LocationDto
>('stock.update-location.v1')
/** İzin: stock.warehouse.manage. Sistem lokasyonu ve alt lokasyonu olan lokasyon silinmez. */
export const DeleteLocation = defineCommand<{ readonly id: string }, void>('stock.delete-location.v1')
