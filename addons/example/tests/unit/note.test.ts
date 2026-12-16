import { describe, expect, it } from 'vitest'
import { Note } from '../../domain/models/note.ts'
import { InvalidNoteTitleError } from '../../domain/errors/note-errors.ts'

describe('Note', () => {
  const now = new Date('2026-01-01T00:00:00Z')

  it('başlığı kırpar ve oluşturur', () => {
    const note = Note.create({ id: '01J0000000000000000000000A', title: '  Toplantı  ', now })
    expect(note.title).toBe('Toplantı')
    expect(note.body).toBe('')
  })

  it('boş veya çok uzun başlığı reddeder', () => {
    expect(() => Note.create({ id: 'x', title: '   ', now })).toThrow(InvalidNoteTitleError)
    expect(() => Note.create({ id: 'x', title: 'a'.repeat(121), now })).toThrow(InvalidNoteTitleError)
  })
})
