import type { HttpRegistry } from '@atlas/sdk'
import { createNote, listNotes } from './controllers/notes.controller.ts'

/** Route'lar modül namespace'inde kaydolur: /example/... (PDF 4.8, Aşama 4). */
export function registerRoutes(http: HttpRegistry): void {
  http.route({ method: 'GET', path: '/notes', name: 'notes.index', access: { permission: 'example.note.read' }, handle: listNotes })
  http.route({ method: 'POST', path: '/notes', name: 'notes.store', access: { permission: 'example.note.create' }, handle: createNote })
}
