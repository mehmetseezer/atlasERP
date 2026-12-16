import type { ScopedTable } from '@atlas/sdk'
import type { NoteRepository } from '../../../application/ports/note.repository.ts'
import type { Note } from '../../../domain/models/note.ts'
import { NoteMapper, type NoteRow } from '../mappers/note.mapper.ts'

/** company_id kapsamı ScopedTable tarafından zorunlu kılınır; repository bilmez. */
export class ScopedNoteRepository implements NoteRepository {
  readonly #table: ScopedTable<NoteRow>

  constructor(table: ScopedTable<NoteRow>) {
    this.#table = table
  }

  add(note: Note): void {
    this.#table.insert(NoteMapper.toRow(note))
  }

  list(limit: number): Note[] {
    return this.#table.find({}, { orderBy: [['id', 'desc']], limit }).map(NoteMapper.toDomain)
  }
}
