import type { QueryHandlerRegistration } from '@atlas/sdk'
import { ListNotes, type NoteDto } from '../../contracts/index.ts'
import type { NoteRepository } from '../ports/note.repository.ts'
import { toNoteDto } from '../dto/note.dto.ts'

export function listNotesHandler(notes: NoteRepository): QueryHandlerRegistration<{ limit?: number }, NoteDto[]> {
  return {
    query: ListNotes,
    access: { permission: 'example.note.read' },
    async handle(input) {
      const limit = Math.min(Math.max(Math.trunc(input.limit ?? 50), 1), 200)
      return (await notes.list(limit)).map(toNoteDto)
    },
  }
}
