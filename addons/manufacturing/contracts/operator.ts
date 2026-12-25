/** Operatörler sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface OperatorDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly badge: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface OperatorInput {
  readonly code: string
  readonly name: string
  readonly badge?: string
  readonly active?: boolean
}

/** İzin: manufacturing.operator.read */
export const ListOperators = defineQuery<Record<string, never>, OperatorDto[]>('manufacturing.list-operators.v1')
/** İzin: manufacturing.operator.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageOperators = defineQuery<{ readonly grid: PageRequest }, PageResult<OperatorDto>>('manufacturing.page-operators.v1')
/** İzin: manufacturing.operator.read */
export const GetOperator = defineQuery<{ readonly id: string }, OperatorDto>('manufacturing.get-operator.v1')
/** İzin: manufacturing.operator.create */
export const CreateOperator = defineCommand<OperatorInput, OperatorDto>('manufacturing.create-operator.v1')
/** İzin: manufacturing.operator.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateOperator = defineCommand<
  OperatorInput & { readonly id: string; readonly version: number },
  OperatorDto
>('manufacturing.update-operator.v1')
/** İzin: manufacturing.operator.delete */
export const DeleteOperator = defineCommand<{ readonly id: string }, void>('manufacturing.delete-operator.v1')
