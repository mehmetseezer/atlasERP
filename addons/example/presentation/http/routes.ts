import type { HttpRegistry } from '@atlas/sdk'
import { createNote, listNotes } from './controllers/notes.controller.ts'
import { demoOrderNew, demoOrderShow, demoOrders, demoWorkspace } from './controllers/demo.controller.ts'

/** Route'lar modül namespace'inde kaydolur: /example/... (PDF 4.8, Aşama 4). */
export function registerRoutes(http: HttpRegistry): void {
  http.route({ method: 'GET', path: '/notes', name: 'notes.index', access: { permission: 'example.note.read' }, handle: listNotes })
  // Tasarım önizlemesi (sabit veri): docs/design/kurumsal-v4 ile birebir
  const read = { permission: 'example.note.read' }
  http.route({ method: 'GET', path: '/demo', name: 'demo.workspace', access: read, handle: demoWorkspace })
  http.route({ method: 'GET', path: '/demo/orders', name: 'demo.orders', access: read, handle: demoOrders })
  http.route({ method: 'GET', path: '/demo/orders/new', name: 'demo.orders.new', access: read, handle: demoOrderNew })
  http.route({ method: 'GET', path: '/demo/orders/:id', name: 'demo.orders.show', access: read, handle: demoOrderShow })
  http.route({ method: 'POST', path: '/notes', name: 'notes.store', access: { permission: 'example.note.create' }, handle: createNote })
}
