import type { PublisherRegistry } from '@atlas/sdk'
import { NoteCreatedV1, parseNoteCreatedV1 } from '../../../contracts/index.ts'

/** Modülün yayımladığı olaylar ve şemaları (PDF 4.7 registerPublishers). */
export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: NoteCreatedV1, validate: parseNoteCreatedV1 })
}
