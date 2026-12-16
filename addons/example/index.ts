/** Composition root (PDF 4.7): yalnızca register / boot / shutdown; iş mantığı yok. */
import { defineModule } from '@atlas/sdk'
import { createNoteHandler } from './application/commands/create-note.handler.ts'
import { listNotesHandler } from './application/queries/list-notes.handler.ts'
import type { NoteRow } from './infrastructure/persistence/mappers/note.mapper.ts'
import { ScopedNoteRepository } from './infrastructure/persistence/repositories/note.repository.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'

export default defineModule({
  register(ctx) {
    const notes = new ScopedNoteRepository(ctx.data.table<NoteRow>('example_notes'))
    registerPermissions(ctx.permissions)
    ctx.commands.register(createNoteHandler(notes))
    ctx.queries.register(listNotesHandler(notes))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
  },
  boot(ctx) {
    ctx.logger.info('example modülü hazır')
  },
})
