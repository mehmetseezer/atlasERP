/** Yerler sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface LocationDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly address: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface LocationInput {
  readonly code: string
  readonly name: string
  readonly address?: string
}

/** İzin: assets.location.read */
export const ListLocations = defineQuery<Record<string, never>, LocationDto[]>('assets.list-locations.v1')
/** İzin: assets.location.read */
export const GetLocation = defineQuery<{ readonly id: string }, LocationDto>('assets.get-location.v1')
/** İzin: assets.location.create */
export const CreateLocation = defineCommand<LocationInput, LocationDto>('assets.create-location.v1')
/** İzin: assets.location.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateLocation = defineCommand<
  LocationInput & { readonly id: string; readonly version: number },
  LocationDto
>('assets.update-location.v1')
/** İzin: assets.location.delete */
export const DeleteLocation = defineCommand<{ readonly id: string }, void>('assets.delete-location.v1')
