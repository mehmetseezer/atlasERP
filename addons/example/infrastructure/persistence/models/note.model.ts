import { BaseModel, defineModel } from '@atlas/sdk'

/**
 * example_notes tablosunun Lucid modeli (PDF 4.3 persistence/models, ADR-0001).
 * Persistence ayrıntısıdır: domain'e sızmaz, mapper `Note` aggregate'ine çevirir.
 * company_id kapsamı ve version ile optimistic concurrency, model
 * `ctx.data.model()` ile bağlandığında Core tarafından uygulanır.
 */
export class NoteModel extends BaseModel {
  declare id: string
  declare companyId: string
  declare title: string
  declare body: string
  declare version: number
  declare createdAt: string
}

defineModel(NoteModel, {
  table: 'example_notes',
  columns: {
    id: { isPrimary: true },
    companyId: {},
    title: {},
    body: {},
    version: {},
    createdAt: {},
  },
})
