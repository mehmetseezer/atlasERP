import { Note } from '../../../domain/models/note.ts'
import type { NoteModel } from '../models/note.model.ts'

/** Persistence modeli ↔ domain dönüşümü yalnızca burada (PDF 4.4). */
export const NoteMapper = {
  toAttributes(note: Note): Pick<NoteModel, 'id' | 'title' | 'body' | 'createdAt'> {
    return { id: note.id, title: note.title, body: note.body, createdAt: note.createdAt.toISOString() }
  },
  toDomain(model: NoteModel): Note {
    return Note.restore({ id: model.id, title: model.title, body: model.body, createdAt: new Date(model.createdAt) })
  },
}
