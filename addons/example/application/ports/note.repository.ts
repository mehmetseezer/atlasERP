import type { Note } from '../../domain/models/note.ts'

/** Modülün kendi dilinde repository portu; infrastructure uygular. */
export interface NoteRepository {
  add(note: Note): void
  list(limit: number): Note[]
}
