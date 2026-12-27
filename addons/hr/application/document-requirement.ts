/**
 * Belge zorunlulukları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateDocumentRequirement,
  DeleteDocumentRequirement,
  GetDocumentRequirement,
  ListDocumentRequirements,
  PageDocumentRequirements,
  UpdateDocumentRequirement,
  type DocumentRequirementDto,
  type DocumentRequirementInput,
} from '../contracts/index.ts'

export type DocumentRequirementRow = {
  id: string
  company_id: string
  type_id: string
  position_id: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.document-requirement.read' } as const
const CREATE = { permission: 'hr.document-requirement.create' } as const
const UPDATE = { permission: 'hr.document-requirement.update' } as const
const DELETE = { permission: 'hr.document-requirement.delete' } as const
const RESOURCE = 'hr.document-requirement'


export function toDocumentRequirement(r: DocumentRequirementRow): DocumentRequirementDto {
  return {
    id: r.id,
    typeId: r.type_id,
    positionId: r.position_id,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readDocumentRequirementInput(r: InputReader): DocumentRequirementInput {
  const typeId = r.text('typeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const positionId = r.text('positionId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  return {
    typeId: typeId as string,
    positionId: positionId as string,
  }
}

const columnsOf = (input: DocumentRequirementInput) => ({
    type_id: input.typeId,
    position_id: input.positionId,
})

/** Birlikte benzersiz alanlar; biri boşsa kayıt kurala girmez. Eşzamanlı kaydı tablodaki benzersiz indeks durdurur. */
async function assertUniqueSets(table: ScopedTable<DocumentRequirementRow>, input: DocumentRequirementInput, selfId?: string) {
  const sets: ReadonlyArray<{ where: Partial<DocumentRequirementRow>; paths: readonly string[]; message: string }> = [
    { where: { type_id: input.typeId, position_id: input.positionId }, paths: ['typeId', 'positionId'], message: __('aynı Belge türü + Pozisyon ile kayıt var') },
  ]
  for (const { where, paths, message } of sets) {
    if (Object.values(where).some((v) => v === null || v === '')) continue
    const clash = await table.findOne(where)
    if (clash && clash.id !== selfId) throw new ValidationError(__('Geçersiz girdi'), paths.map((path) => ({ path, message })))
  }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/document-requirement-refs.ts). */
export interface DocumentRequirementRefs {
  typeId(id: string): Promise<unknown>
  positionId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: DocumentRequirementRefs, input: DocumentRequirementInput, before?: DocumentRequirementRow) {
  const links = [
    { path: 'typeId', value: input.typeId, old: before?.type_id, find: refs.typeId },
    { path: 'positionId', value: input.positionId, old: before?.position_id, find: refs.positionId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

export function documentRequirementQueryHandlers(table: ScopedTable<DocumentRequirementRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, DocumentRequirementDto[]> = {
    query: ListDocumentRequirements,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toDocumentRequirement)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<DocumentRequirementDto>> = {
    query: PageDocumentRequirements,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { typeId: 'type_id', positionId: 'position_id' }
      )
      return { ...found, rows: found.rows.map(toDocumentRequirement) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, DocumentRequirementDto> = {
    query: GetDocumentRequirement,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Belge zorunluluğu bulunamadı.'))
      return toDocumentRequirement(row)
    },
  }
  return [list, page, get]
}

export function documentRequirementCommandHandlers(table: ScopedTable<DocumentRequirementRow>, refs: DocumentRequirementRefs) {
  const create: CommandHandlerRegistration<DocumentRequirementInput, DocumentRequirementDto> = {
    command: CreateDocumentRequirement,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readDocumentRequirementInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUniqueSets(table, input)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: DocumentRequirementRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toDocumentRequirement(row)
    },
  }

  const update: CommandHandlerRegistration<DocumentRequirementInput & { id: string; version: number }, DocumentRequirementDto> = {
    command: UpdateDocumentRequirement,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readDocumentRequirementInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Belge zorunluluğu bulunamadı.'))
      await assertUniqueSets(table, input, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toDocumentRequirement({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteDocumentRequirement,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Belge zorunluluğu bulunamadı.'))
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
