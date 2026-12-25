/** Kontrol listeleri sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { ChecklistLineDto, ChecklistLineInput } from './checklist-line.ts'

export interface ChecklistDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly notes: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ChecklistInput {
  readonly code: string
  readonly name: string
  readonly notes?: string
  readonly active?: boolean
}

/** Satırlarıyla birlikte kayıt */
export interface ChecklistDetailDto extends ChecklistDto {
  readonly lines: readonly ChecklistLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface ChecklistDocumentInput extends ChecklistInput {
  readonly lines: readonly ChecklistLineInput[]
}

/** İzin: maintenance.checklist.read */
export const ListChecklists = defineQuery<Record<string, never>, ChecklistDto[]>('maintenance.list-checklists.v1')
/** İzin: maintenance.checklist.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageChecklists = defineQuery<{ readonly grid: PageRequest }, PageResult<ChecklistDto>>('maintenance.page-checklists.v1')
/** İzin: maintenance.checklist.read */
export const GetChecklist = defineQuery<{ readonly id: string }, ChecklistDetailDto>('maintenance.get-checklist.v1')
/** İzin: maintenance.checklist.create */
export const CreateChecklist = defineCommand<ChecklistDocumentInput, ChecklistDetailDto>('maintenance.create-checklist.v1')
/** İzin: maintenance.checklist.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateChecklist = defineCommand<
  ChecklistDocumentInput & { readonly id: string; readonly version: number },
  ChecklistDetailDto
>('maintenance.update-checklist.v1')
/** İzin: maintenance.checklist.delete */
export const DeleteChecklist = defineCommand<{ readonly id: string }, void>('maintenance.delete-checklist.v1')
