import type { NoteRepository } from '../../../application/ports/note.repository.ts'
import type { Note } from '../../../domain/models/note.ts'
import { NoteMapper } from '../mappers/note.mapper.ts'
import type { NoteModel } from '../models/note.model.ts'

/**
 * Lucid modeli üzerinden repository. company_id kapsamı, aktif transaction ve
 * version denetimi modele bağlı adapter'dan gelir; repository bunları bilmez.
 */
export class LucidNoteRepository implements NoteRepository {
  readonly #Notes: typeof NoteModel

  constructor(Notes: typeof NoteModel) {
    this.#Notes = Notes
  }

  async add(note: Note): Promise<void> {
    await this.#Notes.create(NoteMapper.toAttributes(note))
  }

  async list(limit: number): Promise<Note[]> {
    const rows = await this.#Notes.query().orderBy('id', 'desc').limit(limit)
    return rows.map(NoteMapper.toDomain)
  }
}
