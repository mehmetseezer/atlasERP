/**
 * Yeniden sipariş kuralları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateReorderRule,
  DeleteReorderRule,
  GetReorderRule,
  ListReorderRules,
  PageReorderRules,
  UpdateReorderRule,
  type ReorderRuleRoute,
  type ReorderRuleDto,
  type ReorderRuleInput,
} from '../contracts/index.ts'

export type ReorderRuleRow = {
  id: string
  company_id: string
  variant_id: string
  warehouse_id: string
  min_qty: string
  max_qty: string
  multiple_qty: string | null
  route: string
  lead_days: number | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'stock.reorder-rule.read' } as const
const CREATE = { permission: 'stock.reorder-rule.create' } as const
const UPDATE = { permission: 'stock.reorder-rule.update' } as const
const DELETE = { permission: 'stock.reorder-rule.delete' } as const
const RESOURCE = 'stock.reorder-rule'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toReorderRule(r: ReorderRuleRow): ReorderRuleDto {
  return {
    id: r.id,
    variantId: r.variant_id,
    warehouseId: r.warehouse_id,
    minQty: r.min_qty,
    maxQty: r.max_qty,
    multipleQty: r.multiple_qty,
    route: r.route as ReorderRuleRoute,
    leadDays: r.lead_days,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readReorderRuleInput(r: InputReader): ReorderRuleInput {
  const variantId = r.text('variantId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const warehouseId = r.text('warehouseId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const minQty = r.text('minQty', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('minQty', minQty, { min: '0' })
  const maxQty = r.text('maxQty', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('maxQty', maxQty, { min: '0' })
  const multipleQty = r.text('multipleQty', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('multipleQty', multipleQty, { min: '0' })
  if (minQty && maxQty && Number(maxQty) < Number(minQty)) r.issues.push({ path: 'maxQty', message: __('en az miktardan küçük olamaz') })
  const route = r.text('route', { required: true, pattern: /^(buy|manufacture)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const leadDays = r.int('leadDays', { min: 0, max: 365 })
  const active = r.bool('active') ?? true
  return {
    variantId: variantId as string,
    warehouseId: warehouseId as string,
    minQty: minQty as string,
    maxQty: maxQty as string,
    ...(multipleQty !== undefined ? { multipleQty } : {}),
    route: route as ReorderRuleRoute,
    ...(leadDays !== undefined ? { leadDays } : {}),
    active,
  }
}

const columnsOf = (input: ReorderRuleInput) => ({
    variant_id: input.variantId,
    warehouse_id: input.warehouseId,
    min_qty: input.minQty,
    max_qty: input.maxQty,
    multiple_qty: input.multipleQty ?? null,
    route: input.route,
    lead_days: input.leadDays ?? null,
    active: input.active ? 1 : 0,
})

/** Birlikte benzersiz alanlar; biri boşsa kayıt kurala girmez. Eşzamanlı kaydı tablodaki benzersiz indeks durdurur. */
async function assertUniqueSets(table: ScopedTable<ReorderRuleRow>, input: ReorderRuleInput, selfId?: string) {
  const sets: ReadonlyArray<{ where: Partial<ReorderRuleRow>; paths: readonly string[]; message: string }> = [
    { where: { variant_id: input.variantId, warehouse_id: input.warehouseId }, paths: ['variantId', 'warehouseId'], message: __('aynı Ürün + Depo ile kayıt var') },
  ]
  for (const { where, paths, message } of sets) {
    if (Object.values(where).some((v) => v === null || v === '')) continue
    const clash = await table.findOne(where)
    if (clash && clash.id !== selfId) throw new ValidationError(__('Geçersiz girdi'), paths.map((path) => ({ path, message })))
  }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/reorder-rule-refs.ts). */
export interface ReorderRuleRefs {
  variantId(id: string): Promise<unknown>
  warehouseId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ReorderRuleRefs, input: ReorderRuleInput, before?: ReorderRuleRow) {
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

export function reorderRuleQueryHandlers(table: ScopedTable<ReorderRuleRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ReorderRuleDto[]> = {
    query: ListReorderRules,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toReorderRule)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ReorderRuleDto>> = {
    query: PageReorderRules,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { variantId: 'variant_id', warehouseId: 'warehouse_id' }
      )
      return { ...found, rows: found.rows.map(toReorderRule) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ReorderRuleDto> = {
    query: GetReorderRule,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Yeniden sipariş kuralı bulunamadı.'))
      return toReorderRule(row)
    },
  }
  return [list, page, get]
}

export function reorderRuleCommandHandlers(table: ScopedTable<ReorderRuleRow>, refs: ReorderRuleRefs) {
  const create: CommandHandlerRegistration<ReorderRuleInput, ReorderRuleDto> = {
    command: CreateReorderRule,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readReorderRuleInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUniqueSets(table, input)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: ReorderRuleRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toReorderRule(row)
    },
  }

  const update: CommandHandlerRegistration<ReorderRuleInput & { id: string; version: number }, ReorderRuleDto> = {
    command: UpdateReorderRule,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readReorderRuleInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Yeniden sipariş kuralı bulunamadı.'))
      await assertUniqueSets(table, input, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toReorderRule({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteReorderRule,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Yeniden sipariş kuralı bulunamadı.'))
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
