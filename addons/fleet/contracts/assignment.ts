/** Sürücü atamaları sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface AssignmentDto {
  readonly id: string
  readonly vehicleId: string
  readonly driverId: string
  readonly driverUserId: string | null
  readonly startsOn: string
  readonly startKm: number
  readonly endsOn: string | null
  readonly endKm: number | null
  readonly note: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AssignmentInput {
  readonly vehicleId: string
  readonly driverId: string
  readonly startsOn: string
  readonly startKm: number
  readonly endsOn?: string
  readonly endKm?: number
  readonly note?: string
}

/** İzin: fleet.assignment.read */
export const ListAssignments = defineQuery<Record<string, never>, AssignmentDto[]>('fleet.list-assignments.v1')
/** İzin: fleet.assignment.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageAssignments = defineQuery<{ readonly grid: PageRequest }, PageResult<AssignmentDto>>('fleet.page-assignments.v1')
/** İzin: fleet.assignment.read */
export const GetAssignment = defineQuery<{ readonly id: string }, AssignmentDto>('fleet.get-assignment.v1')
/** İzin: fleet.assignment.create */
export const CreateAssignment = defineCommand<AssignmentInput, AssignmentDto>('fleet.create-assignment.v1')
/** İzin: fleet.assignment.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateAssignment = defineCommand<
  AssignmentInput & { readonly id: string; readonly version: number },
  AssignmentDto
>('fleet.update-assignment.v1')
/** İzin: fleet.assignment.delete */
export const DeleteAssignment = defineCommand<{ readonly id: string }, void>('fleet.delete-assignment.v1')
/** İzin: fleet.assignment.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListAssignmentLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('fleet.list-assignment-link-choices.v1')
