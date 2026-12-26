/** Segmentler sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface SegmentDto {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SegmentInput {
  readonly name: string
  readonly description?: string
}

/** İzin: contacts.partner.read */
export const ListSegments = defineQuery<Record<string, never>, SegmentDto[]>('contacts.list-segments.v1')
/** İzin: contacts.partner.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageSegments = defineQuery<{ readonly grid: PageRequest }, PageResult<SegmentDto>>('contacts.page-segments.v1')
/** İzin: contacts.partner.read */
export const GetSegment = defineQuery<{ readonly id: string }, SegmentDto>('contacts.get-segment.v1')
/** İzin: contacts.settings.manage */
export const CreateSegment = defineCommand<SegmentInput, SegmentDto>('contacts.create-segment.v1')
/** İzin: contacts.settings.manage. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateSegment = defineCommand<
  SegmentInput & { readonly id: string; readonly version: number },
  SegmentDto
>('contacts.update-segment.v1')
/** İzin: contacts.settings.manage */
export const DeleteSegment = defineCommand<{ readonly id: string }, void>('contacts.delete-segment.v1')
