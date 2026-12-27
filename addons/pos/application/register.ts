/**
 * Kasalar ve ÖKC: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateRegister,
  DeleteRegister,
  GetRegister,
  ListRegisters,
  PageRegisters,
  UpdateRegister,
  type RegisterDto,
  type RegisterInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type RegisterRow = {
  id: string
  company_id: string
  code: string
  name: string
  store_id: string
  cashbox_id: string
  card_account_id: string
  ecr_provider: string
  ecr_device_id: string
  ecr_model: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'pos.register.read' } as const
const CREATE = { permission: 'pos.register.create' } as const
const UPDATE = { permission: 'pos.register.update' } as const
const DELETE = { permission: 'pos.register.delete' } as const
const RESOURCE = 'pos.register'
const CODE = /^[A-Z0-9_-]+$/

export function toRegister(r: RegisterRow): RegisterDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    storeId: r.store_id,
    cashboxId: r.cashbox_id,
    cardAccountId: r.card_account_id,
    ecrProvider: r.ecr_provider,
    ecrDeviceId: r.ecr_device_id,
    ecrModel: r.ecr_model,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readRegisterInput(r: InputReader): RegisterInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const storeId = r.text('storeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const cashboxId = r.text('cashboxId', { required: true, max: 200 }) ?? ''
  const cardAccountId = r.text('cardAccountId', { max: 200 }) ?? ''
  const ecrProvider = r.text('ecrProvider', { max: 200 }) ?? ''
  const ecrDeviceId = r.text('ecrDeviceId', { max: 200 }) ?? ''
  const ecrModel = r.text('ecrModel', { max: 200 }) ?? ''
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    storeId: storeId as string,
    cashboxId,
    cardAccountId,
    ecrProvider,
    ecrDeviceId,
    ecrModel,
    active,
  }
}

const columnsOf = (input: RegisterInput) => ({
    code: input.code,
    name: input.name,
    store_id: input.storeId,
    cashbox_id: input.cashboxId,
    card_account_id: input.cardAccountId ?? '',
    ecr_provider: input.ecrProvider ?? '',
    ecr_device_id: input.ecrDeviceId ?? '',
    ecr_model: input.ecrModel ?? '',
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<RegisterRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/register-refs.ts). */
export interface RegisterRefs {
  storeId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: RegisterRefs, input: RegisterInput, before?: RegisterRow) {
  const links = [
    { path: 'storeId', value: input.storeId, old: before?.store_id, find: refs.storeId },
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

export function registerQueryHandlers(table: ScopedTable<RegisterRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, RegisterDto[]> = {
    query: ListRegisters,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toRegister)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<RegisterDto>> = {
    query: PageRegisters,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', storeId: 'store_id', cashboxId: 'cashbox_id', cardAccountId: 'card_account_id', ecrProvider: 'ecr_provider' }
      )
      return { ...found, rows: found.rows.map(toRegister) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, RegisterDto> = {
    query: GetRegister,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kasa bulunamadı.'))
      return toRegister(row)
    },
  }
  return [list, page, get]
}

export function registerCommandHandlers(table: ScopedTable<RegisterRow>, refs: RegisterRefs, rules: RecordRules<RegisterInput, RegisterRow>) {
  const create: CommandHandlerRegistration<RegisterInput, RegisterDto> = {
    command: CreateRegister,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readRegisterInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      const own = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: RegisterRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
        ...own,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toRegister(row)
    },
  }

  const update: CommandHandlerRegistration<RegisterInput & { id: string; version: number }, RegisterDto> = {
    command: UpdateRegister,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readRegisterInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kasa bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toRegister({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteRegister,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kasa bulunamadı.'))
      await rules.remove?.(row, ctx)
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
