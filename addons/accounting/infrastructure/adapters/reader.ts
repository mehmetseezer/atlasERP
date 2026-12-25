import type { EventDefinition } from '@atlas/sdk'
import type { SourceEventDocument } from '../../application/ports/source-documents.ts'

/** Dinlenen olay ve içeriğini kaynak belgeye çeviren çözücü */
export type SourceEventReader = readonly [EventDefinition<unknown>, (payload: unknown) => SourceEventDocument]
