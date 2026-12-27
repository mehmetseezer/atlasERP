import { __ } from '@atlas/kernel'
import { InvalidNoteTitleError } from '../errors/note-errors.ts'

export const NOTE_TITLE_MAX = 120

export interface NoteProps {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly createdAt: Date
}

/** Not aggregate'i: saf TypeScript, framework ve veritabanı bilmez. */
export class Note {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly createdAt: Date

  private constructor(props: NoteProps) {
    this.id = props.id
    this.title = props.title
    this.body = props.body
    this.createdAt = props.createdAt
  }

  static create(input: { id: string; title: string; body?: string; now: Date }): Note {
    const title = input.title.trim()
    if (title.length === 0) throw new InvalidNoteTitleError(__('Not başlığı boş olamaz.'))
    if (title.length > NOTE_TITLE_MAX) {
      throw new InvalidNoteTitleError(__('Not başlığı en fazla {NOTE_TITLE_MAX} karakter olabilir.', { NOTE_TITLE_MAX }))
    }
    return new Note({ id: input.id, title, body: input.body?.trim() ?? '', createdAt: input.now })
  }

  static restore(props: NoteProps): Note {
    return new Note(props)
  }
}
