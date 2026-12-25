/** AQL tabloları sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { AqlTableLineDto, AqlTableLineInput } from './aql-table-line.ts'

export interface AqlTableDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly notes: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AqlTableInput {
  readonly code: string
  readonly name: string
  readonly notes?: string
  readonly active?: boolean
}

/** Satırlarıyla birlikte kayıt */
export interface AqlTableDetailDto extends AqlTableDto {
  readonly lines: readonly AqlTableLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface AqlTableDocumentInput extends AqlTableInput {
  readonly lines: readonly AqlTableLineInput[]
}

/** İzin: quality.aql-table.read */
export const ListAqlTables = defineQuery<Record<string, never>, AqlTableDto[]>('quality.list-aql-tables.v1')
/** İzin: quality.aql-table.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageAqlTables = defineQuery<{ readonly grid: PageRequest }, PageResult<AqlTableDto>>('quality.page-aql-tables.v1')
/** İzin: quality.aql-table.read */
export const GetAqlTable = defineQuery<{ readonly id: string }, AqlTableDetailDto>('quality.get-aql-table.v1')
/** İzin: quality.aql-table.create */
export const CreateAqlTable = defineCommand<AqlTableDocumentInput, AqlTableDetailDto>('quality.create-aql-table.v1')
/** İzin: quality.aql-table.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateAqlTable = defineCommand<
  AqlTableDocumentInput & { readonly id: string; readonly version: number },
  AqlTableDetailDto
>('quality.update-aql-table.v1')
/** İzin: quality.aql-table.delete */
export const DeleteAqlTable = defineCommand<{ readonly id: string }, void>('quality.delete-aql-table.v1')
/** İzin: quality.aql-table.create. AQL 1,0, 2,5 ve 4,0 tablolarını (ISO 2859-1, seviye II, normal) ekler; kodu kayıtlı olan atlanır. */
export const LoadStandardAqlTables = defineCommand<Record<string, never>, { readonly added: number }>('quality.load-standard-aql-tables.v1')
