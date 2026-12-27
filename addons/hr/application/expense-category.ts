/**
 * Masraf türleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateExpenseCategory,
  DeleteExpenseCategory,
  GetExpenseCategory,
  ListExpenseCategories,
  UpdateExpenseCategory,
  DefaultExpenseCategories,
  LoadDefaultExpenseCategories,
  type ExpenseCategoryDto,
  type ExpenseCategoryInput,
} from '../contracts/index.ts'

export type ExpenseCategoryRow = {
  id: string
  company_id: string
  code: string
  name: string
  receipt_required: number
  daily_limit: string | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.expense-category.read' } as const
const CREATE = { permission: 'hr.expense-category.create' } as const
const UPDATE = { permission: 'hr.expense-category.update' } as const
const DELETE = { permission: 'hr.expense-category.delete' } as const
const RESOURCE = 'hr.expense-category'
const CODE = /^[A-Z0-9_-]+$/
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toExpenseCategory(r: ExpenseCategoryRow): ExpenseCategoryDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    receiptRequired: r.receipt_required === 1,
    dailyLimit: r.daily_limit,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readExpenseCategoryInput(r: InputReader): ExpenseCategoryInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const receiptRequired = r.bool('receiptRequired') ?? true
  const dailyLimit = r.text('dailyLimit', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('dailyLimit', dailyLimit, { min: '0' })
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    receiptRequired,
    ...(dailyLimit !== undefined ? { dailyLimit } : {}),
    active,
  }
}

const columnsOf = (input: ExpenseCategoryInput) => ({
    code: input.code,
    name: input.name,
    receipt_required: input.receiptRequired ? 1 : 0,
    daily_limit: input.dailyLimit ?? null,
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<ExpenseCategoryRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function expenseCategoryQueryHandlers(table: ScopedTable<ExpenseCategoryRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ExpenseCategoryDto[]> = {
    query: ListExpenseCategories,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toExpenseCategory)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ExpenseCategoryDto> = {
    query: GetExpenseCategory,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Masraf türü bulunamadı.'))
      return toExpenseCategory(row)
    },
  }
  return [list, get]
}

export function expenseCategoryCommandHandlers(table: ScopedTable<ExpenseCategoryRow>) {
  const create: CommandHandlerRegistration<ExpenseCategoryInput, ExpenseCategoryDto> = {
    command: CreateExpenseCategory,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readExpenseCategoryInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: ExpenseCategoryRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toExpenseCategory(row)
    },
  }

  const update: CommandHandlerRegistration<ExpenseCategoryInput & { id: string; version: number }, ExpenseCategoryDto> = {
    command: UpdateExpenseCategory,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readExpenseCategoryInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Masraf türü bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toExpenseCategory({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteExpenseCategory,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Masraf türü bulunamadı.'))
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
    command: LoadDefaultExpenseCategories,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultExpenseCategories) {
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
