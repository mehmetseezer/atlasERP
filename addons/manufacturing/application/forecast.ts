/**
 * Satış tahminleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateForecast,
  DeleteForecast,
  GetForecast,
  ListForecasts,
  PageForecasts,
  UpdateForecast,
  type ForecastDto,
  type ForecastDetailDto,
  type ForecastDocumentInput,
  type ForecastInput,
} from '../contracts/index.ts'
import { forecastProblems } from '../domain/forecast.ts'
import {
  findForecastLines,
  readForecastLines,
  saveForecastLines,
  type ForecastLineRow,
} from './forecast-line.ts'

export type ForecastRow = {
  id: string
  company_id: string
  variant_id: string
  warehouse_id: string
  active: number
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'manufacturing.forecast.read' } as const
const CREATE = { permission: 'manufacturing.forecast.create' } as const
const UPDATE = { permission: 'manufacturing.forecast.update' } as const
const DELETE = { permission: 'manufacturing.forecast.delete' } as const
const RESOURCE = 'manufacturing.forecast'


export function toForecast(r: ForecastRow): ForecastDto {
  return {
    id: r.id,
    variantId: r.variant_id,
    warehouseId: r.warehouse_id,
    active: r.active === 1,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readForecastInput(r: InputReader): ForecastInput {
  const variantId = r.text('variantId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const warehouseId = r.text('warehouseId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const active = r.bool('active') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    variantId: variantId as string,
    warehouseId: warehouseId as string,
    active,
    notes,
  }
}

const columnsOf = (input: ForecastInput) => ({
    variant_id: input.variantId,
    warehouse_id: input.warehouseId,
    active: input.active ? 1 : 0,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/forecast-refs.ts). */
export interface ForecastRefs {
  variantId(id: string): Promise<unknown>
  warehouseId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ForecastRefs, input: ForecastInput, before?: ForecastRow) {
  const links = [
    { path: 'variantId', value: input.variantId, old: before?.variant_id, find: refs.variantId },
    { path: 'warehouseId', value: input.warehouseId, old: before?.warehouse_id, find: refs.warehouseId },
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

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<ForecastLineRow>, row: ForecastRow): Promise<ForecastDetailDto> {
  return { ...toForecast(row), lines: await findForecastLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/forecast.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof forecastProblems>[0]) {
  const problems = forecastProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

/** Bir ürünün bir depoda tek tahmini olur; aylar onun satırlarıdır. */
async function assertUnique(table: ScopedTable<ForecastRow>, input: ForecastInput, selfId?: string) {
  if ((await table.find({ variant_id: input.variantId, warehouse_id: input.warehouseId })).some((r) => r.id !== selfId))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'variantId', message: __('bu ürünün bu depoda tahmini var; ayları o kayda ekleyin') }])
}

export function forecastQueryHandlers(table: ScopedTable<ForecastRow>, lines: ScopedTable<ForecastLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ForecastDto[]> = {
    query: ListForecasts,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toForecast)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ForecastDto>> = {
    query: PageForecasts,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { variantId: 'variant_id', warehouseId: 'warehouse_id' }
      )
      return { ...found, rows: found.rows.map(toForecast) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ForecastDetailDto> = {
    query: GetForecast,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Satış tahmini bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function forecastCommandHandlers(table: ScopedTable<ForecastRow>, lines: ScopedTable<ForecastLineRow>, refs: ForecastRefs) {
  const create: CommandHandlerRegistration<ForecastDocumentInput, ForecastDetailDto> = {
    command: CreateForecast,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readForecastInput(r), lines: readForecastLines(input, r) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertUnique(table, input)
      assertComplete(input.lines)
      const now = ctx.now().toISOString()
      const row: ForecastRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveForecastLines(lines, ctx, row.id, input.lines)
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<ForecastDocumentInput & { id: string; version: number }, ForecastDetailDto> = {
    command: UpdateForecast,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = { ...readForecastInput(r), lines: readForecastLines(input, r) }
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Satış tahmini bulunamadı.'))
      await assertRefs(refs, input, before)
      await assertUnique(table, input, before.id)
      assertComplete(input.lines)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveForecastLines(lines, ctx, before.id, input.lines)
      ctx.audit.resource(RESOURCE, before.id)
      return detail(lines, { ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteForecast,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Satış tahmini bulunamadı.'))
      try {
        await lines.delete({ forecast_id: row.id })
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
