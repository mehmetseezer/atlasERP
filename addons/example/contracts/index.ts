/**
 * Example modülünün TEK public yüzeyi (PDF 4.3). Diğer modüller yalnızca
 * buradan import eder; sürümlü adlar kırıcı değişiklikte yeni sürüm alır.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface NoteDto {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly createdAt: string
}

export interface CreateNoteInput {
  readonly title: string
  readonly body?: string
}

export const CreateNote = defineCommand<CreateNoteInput, NoteDto>('example.create-note.v1')
export const ListNotes = defineQuery<{ readonly limit?: number }, NoteDto[]>('example.list-notes.v1')

export * from './events/note-created.v1.ts'
