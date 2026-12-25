/** Ölçüm aletleri: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { InstrumentDto } from './instrument.ts'

/** İzin: quality.instrument.export. Bütün kayıtlar. */
export const ExportInstruments = defineQuery<Record<string, never>, InstrumentDto[]>('quality.export-instruments.v1')
