/**
 * Belge türleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateDocumentType,
  DeleteDocumentType,
  GetDocumentType,
  ListDocumentTypes,
  UpdateDocumentType,
  type DocumentTypeRequirement,
  DefaultDocumentTypes,
  LoadDefaultDocumentTypes,
  type DocumentTypeDto,
  type DocumentTypeInput,
} from '../contracts/index.ts'

export type DocumentTypeRow = {
  id: string
  company_id: string
  code: string
  name: string
  requirement: string
  validity_months: number | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.document-type.read' } as const
const CREATE = { permission: 'hr.document-type.create' } as const
const UPDATE = { permission: 'hr.document-type.update' } as const
const DELETE = { permission: 'hr.document-type.delete' } as const
const RESOURCE = 'hr.document-type'
const CODE = /^[A-Z0-9_-]+$/

export function toDocumentType(r: DocumentTypeRow): DocumentTypeDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    requirement: r.requirement as DocumentTypeRequirement,
    validityMonths: r.validity_months,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readDocumentTypeInput(r: InputReader): DocumentTypeInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const requirement = r.text('requirement', { required: true, pattern: /^(all|positions|optional)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const validityMonths = r.int('validityMonths', { min: 1, max: 600 })
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    requirement: requirement as DocumentTypeRequirement,
    ...(validityMonths !== undefined ? { validityMonths } : {}),
    active,
  }
}

const columnsOf = (input: DocumentTypeInput) => ({
    code: input.code,
    name: input.name,
    requirement: input.requirement,
    validity_months: input.validityMonths ?? null,
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<DocumentTypeRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function documentTypeQueryHandlers(table: ScopedTable<DocumentTypeRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, DocumentTypeDto[]> = {
    query: ListDocumentTypes,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toDocumentType)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, DocumentTypeDto> = {
    query: GetDocumentType,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Belge türü bulunamadı.'))
      return toDocumentType(row)
    },
  }
  return [list, get]
}

export function documentTypeCommandHandlers(table: ScopedTable<DocumentTypeRow>) {
  const create: CommandHandlerRegistration<DocumentTypeInput, DocumentTypeDto> = {
    command: CreateDocumentType,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readDocumentTypeInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: DocumentTypeRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toDocumentType(row)
    },
  }

  const update: CommandHandlerRegistration<DocumentTypeInput & { id: string; version: number }, DocumentTypeDto> = {
    command: UpdateDocumentType,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readDocumentTypeInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Belge türü bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toDocumentType({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteDocumentType,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Belge türü bulunamadı.'))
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

  const loadDefaults: CommandHandlerRegistration<Record<string, never>, { added: number }> = {
    command: LoadDefaultDocumentTypes,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultDocumentTypes) {
        if (await table.findOne({ code: seed.code })) continue
        const now = ctx.now().toISOString()
        const id = ctx.newId()
        await table.insert({
          id,
          company_id: ctx.companyId!,
          ...columnsOf(seed),
          version: 1,
          created_at: now,
          updated_at: now,
        })
        ctx.audit.resource(RESOURCE, id)
        added++
      }
      return { added }
    },
  }

  return [create, update, remove, loadDefaults]
}
