import { ValidationError, __ } from '@atlas/kernel'
import type { CommandHandlerRegistration } from '@atlas/sdk'
import { CreateNote, NoteCreatedV1, type CreateNoteInput, type NoteDto } from '../../contracts/index.ts'
import { Note } from '../../domain/models/note.ts'
import type { NoteRepository } from '../ports/note.repository.ts'
import { toNoteDto } from '../dto/note.dto.ts'

/** Use case: not oluştur. Transaction'ı bus açar; handler yalnızca iş kuralını uygular. */
export function createNoteHandler(notes: NoteRepository): CommandHandlerRegistration<CreateNoteInput, NoteDto> {
  return {
    command: CreateNote,
    access: { permission: 'example.note.create' },
    validate(input: unknown): CreateNoteInput {
      const value = input as Partial<CreateNoteInput> | null
      if (typeof value?.title !== 'string') {
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'title', message: __('metin olmalı') }])
      }
      if (value.body !== undefined && typeof value.body !== 'string') {
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'body', message: __('metin olmalı') }])
      }
      return { title: value.title, ...(value.body !== undefined ? { body: value.body } : {}) }
    },
    async handle(input, ctx) {
      const note = Note.create({ id: ctx.newId(), title: input.title, ...(input.body !== undefined ? { body: input.body } : {}), now: ctx.now() })
      await notes.add(note)
      ctx.publish(NoteCreatedV1, { noteId: note.id, title: note.title }, { aggregateId: note.id })
      return toNoteDto(note)
    },
  }
}
