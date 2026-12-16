/**
 * Integration event sözleşmesi: example.note-created.v1 (PDF 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface NoteCreatedV1Payload {
  readonly noteId: string
  readonly title: string
}

export const NoteCreatedV1 = defineEvent<NoteCreatedV1Payload>('example.note-created.v1')

/**
 * Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme
 * testlerinde kaynak olarak kullanılır (PDF 6.4).
 */
export function parseNoteCreatedV1(payload: unknown): NoteCreatedV1Payload {
  const value = payload as Partial<NoteCreatedV1Payload> | null
  if (typeof value?.noteId !== 'string' || value.noteId.length === 0) throw new Error('noteId boş olmayan metin olmalı')
  if (typeof value.title !== 'string') throw new Error('title metin olmalı')
  return { noteId: value.noteId, title: value.title }
}
