/** Departmanlar sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface DepartmentDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly parentId: string | null
  readonly managerId: string | null
  readonly costCenter: string
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DepartmentInput {
  readonly code: string
  readonly name: string
  readonly parentId?: string
  readonly managerId?: string
  readonly costCenter?: string
  readonly isActive?: boolean
}

/** İzin: hr.department.read */
export const ListDepartments = defineQuery<Record<string, never>, DepartmentDto[]>('hr.list-departments.v1')
/** İzin: hr.department.read */
export const GetDepartment = defineQuery<{ readonly id: string }, DepartmentDto>('hr.get-department.v1')
/** İzin: hr.department.create */
export const CreateDepartment = defineCommand<DepartmentInput, DepartmentDto>('hr.create-department.v1')
/** İzin: hr.department.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateDepartment = defineCommand<
  DepartmentInput & { readonly id: string; readonly version: number },
  DepartmentDto
>('hr.update-department.v1')
/** İzin: hr.department.delete */
export const DeleteDepartment = defineCommand<{ readonly id: string }, void>('hr.delete-department.v1')
