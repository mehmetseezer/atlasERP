/** Rotalar sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { RoutingLineDto, RoutingLineInput } from './routing-line.ts'

export interface RoutingDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly active: boolean
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface RoutingInput {
  readonly code: string
  readonly name: string
  readonly active?: boolean
  readonly notes?: string
}

/** Satırlarıyla birlikte kayıt */
export interface RoutingDetailDto extends RoutingDto {
  readonly lines: readonly RoutingLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface RoutingDocumentInput extends RoutingInput {
  readonly lines: readonly RoutingLineInput[]
}

/** İzin: manufacturing.routing.read */
export const ListRoutings = defineQuery<Record<string, never>, RoutingDto[]>('manufacturing.list-routings.v1')
/** İzin: manufacturing.routing.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageRoutings = defineQuery<{ readonly grid: PageRequest }, PageResult<RoutingDto>>('manufacturing.page-routings.v1')
/** İzin: manufacturing.routing.read */
export const GetRouting = defineQuery<{ readonly id: string }, RoutingDetailDto>('manufacturing.get-routing.v1')
/** İzin: manufacturing.routing.create */
export const CreateRouting = defineCommand<RoutingDocumentInput, RoutingDetailDto>('manufacturing.create-routing.v1')
/** İzin: manufacturing.routing.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateRouting = defineCommand<
  RoutingDocumentInput & { readonly id: string; readonly version: number },
  RoutingDetailDto
>('manufacturing.update-routing.v1')
/** İzin: manufacturing.routing.delete */
export const DeleteRouting = defineCommand<{ readonly id: string }, void>('manufacturing.delete-routing.v1')
/** İzin: manufacturing.routing.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListRoutingLinkChoices = defineQuery<
  { readonly source: 'productVariant' },
  Array<{ readonly value: string; readonly label: string }>
>('manufacturing.list-routing-link-choices.v1')
