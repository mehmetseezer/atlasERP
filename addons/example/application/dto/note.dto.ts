import type { NoteDto } from '../../contracts/index.ts'
import type { Note } from '../../domain/models/note.ts'

export function toNoteDto(note: Note): NoteDto {
  return { id: note.id, title: note.title, body: note.body, createdAt: note.createdAt.toISOString() }
}
