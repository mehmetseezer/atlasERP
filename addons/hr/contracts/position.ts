/** Pozisyonlar sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface PositionDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly departmentId: string | null
  readonly headcount: number | null
  readonly grade: string
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface PositionInput {
  readonly code: string
  readonly name: string
  readonly departmentId?: string
  readonly headcount?: number
  readonly grade?: string
  readonly isActive?: boolean
}

/** İzin: hr.position.read */
export const ListPositions = defineQuery<Record<string, never>, PositionDto[]>('hr.list-positions.v1')
/** İzin: hr.position.read */
export const GetPosition = defineQuery<{ readonly id: string }, PositionDto>('hr.get-position.v1')
/** İzin: hr.position.create */
export const CreatePosition = defineCommand<PositionInput, PositionDto>('hr.create-position.v1')
/** İzin: hr.position.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdatePosition = defineCommand<
  PositionInput & { readonly id: string; readonly version: number },
  PositionDto
>('hr.update-position.v1')
/** İzin: hr.position.delete */
export const DeletePosition = defineCommand<{ readonly id: string }, void>('hr.delete-position.v1')
