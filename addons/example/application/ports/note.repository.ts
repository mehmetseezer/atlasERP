import type { Note } from '../../domain/models/note.ts'

/** Modülün kendi dilinde repository portu; infrastructure uygular. */
export interface NoteRepository {
  add(note: Note): Promise<void>
  list(limit: number): Promise<Note[]>
}
