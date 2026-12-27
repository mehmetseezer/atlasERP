/**
 * Çıkış nedenleri (SGK): oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateTerminationCode,
  DeleteTerminationCode,
  GetTerminationCode,
  ListTerminationCodes,
  UpdateTerminationCode,
  DefaultTerminationCodes,
  LoadDefaultTerminationCodes,
  type TerminationCodeDto,
  type TerminationCodeInput,
} from '../contracts/index.ts'

export type TerminationCodeRow = {
  id: string
  company_id: string
  code: string
  name: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.termination-code.read' } as const
const CREATE = { permission: 'hr.termination-code.create' } as const
const UPDATE = { permission: 'hr.termination-code.update' } as const
const DELETE = { permission: 'hr.termination-code.delete' } as const
const RESOURCE = 'hr.termination-code'
const CODE = /^[A-Z0-9_-]+$/

export function toTerminationCode(r: TerminationCodeRow): TerminationCodeDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTerminationCodeInput(r: InputReader): TerminationCodeInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const isActive = r.bool('isActive') ?? true
  return {
    code,
    name,
    isActive,
  }
}

const columnsOf = (input: TerminationCodeInput) => ({
    code: input.code,
    name: input.name,
    is_active: input.isActive ? 1 : 0,
})

/** SGK çıkış kodu şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<TerminationCodeRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function terminationCodeQueryHandlers(table: ScopedTable<TerminationCodeRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TerminationCodeDto[]> = {
    query: ListTerminationCodes,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toTerminationCode)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TerminationCodeDto> = {
    query: GetTerminationCode,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Çıkış nedeni bulunamadı.'))
      return toTerminationCode(row)
    },
  }
  return [list, get]
}

export function terminationCodeCommandHandlers(table: ScopedTable<TerminationCodeRow>) {
  const create: CommandHandlerRegistration<TerminationCodeInput, TerminationCodeDto> = {
    command: CreateTerminationCode,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readTerminationCodeInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: TerminationCodeRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toTerminationCode(row)
    },
  }

  const update: CommandHandlerRegistration<TerminationCodeInput & { id: string; version: number }, TerminationCodeDto> = {
    command: UpdateTerminationCode,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTerminationCodeInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Çıkış nedeni bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toTerminationCode({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTerminationCode,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Çıkış nedeni bulunamadı.'))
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
    command: LoadDefaultTerminationCodes,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultTerminationCodes) {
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
