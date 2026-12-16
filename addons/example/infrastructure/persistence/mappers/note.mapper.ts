import { Note } from '../../../domain/models/note.ts'

/** Tablo satırı ↔ domain dönüşümü yalnızca burada (PDF 4.4). */
export type NoteRow = {
  id: string
  title: string
  body: string
  created_at: string
}

export const NoteMapper = {
  toRow(note: Note): NoteRow {
    return { id: note.id, title: note.title, body: note.body, created_at: note.createdAt.toISOString() }
  },
  toDomain(row: NoteRow): Note {
    return Note.restore({ id: row.id, title: row.title, body: row.body, createdAt: new Date(row.created_at) })
  },
}
