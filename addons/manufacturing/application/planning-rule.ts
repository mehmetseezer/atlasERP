/**
 * Planlama kuralları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreatePlanningRule,
  DeletePlanningRule,
  GetPlanningRule,
  ListPlanningRules,
  PagePlanningRules,
  UpdatePlanningRule,
  type PlanningRuleProcurement,
  type PlanningRuleMethod,
  type PlanningRuleDto,
  type PlanningRuleInput,
} from '../contracts/index.ts'

import { QTY, isDecimal, parse } from '../domain/decimal.ts'

export type PlanningRuleRow = {
  id: string
  company_id: string
  variant_id: string
  warehouse_id: string | null
  procurement: string
  method: string
  fixed_qty: string | null
  period_days: number | null
  min_qty: string | null
  multiple_qty: string | null
  max_qty: string | null
  safety_stock: string | null
  max_stock: string | null
  lead_days: number | null
  margin_days: number | null
  active: number
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'manufacturing.planning-rule.read' } as const
const CREATE = { permission: 'manufacturing.planning-rule.create' } as const
const UPDATE = { permission: 'manufacturing.planning-rule.update' } as const
const DELETE = { permission: 'manufacturing.planning-rule.delete' } as const
const RESOURCE = 'manufacturing.planning-rule'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toPlanningRule(r: PlanningRuleRow): PlanningRuleDto {
  return {
    id: r.id,
    variantId: r.variant_id,
    warehouseId: r.warehouse_id,
    procurement: r.procurement as PlanningRuleProcurement,
    method: r.method as PlanningRuleMethod,
    fixedQty: r.fixed_qty,
    periodDays: r.period_days,
    minQty: r.min_qty,
    multipleQty: r.multiple_qty,
    maxQty: r.max_qty,
    safetyStock: r.safety_stock,
    maxStock: r.max_stock,
    leadDays: r.lead_days,
    marginDays: r.margin_days,
    active: r.active === 1,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Parti kuralının kendi içindeki tutarlılığı: seçilen yöntemin istediği alan dolu, sınırlar birbiriyle uyumlu olmalı. */
export function ruleProblems(v: { readonly [K in 'method' | 'fixedQty' | 'minQty' | 'multipleQty' | 'maxQty' | 'safetyStock' | 'maxStock']?: string | undefined } & { readonly periodDays?: number | undefined }) {
  const q = (text: string | undefined) => parse(text ?? '0', QTY)
  const [min, multiple, most] = [q(v.minQty), q(v.multipleQty), q(v.maxQty)]
  const issues: Array<{ path: string; message: string }> = []
  if (v.method === 'fixed' && q(v.fixedQty) === 0n) issues.push({ path: 'fixedQty', message: __('sabit miktar yönteminde gerekli') })
  if (v.method === 'period' && !v.periodDays) issues.push({ path: 'periodDays', message: __('dönemlik yöntemde gerekli') })
  if (v.method === 'min_max' && q(v.maxStock) <= q(v.safetyStock)) issues.push({ path: 'maxStock', message: __('emniyet stoğundan (en az seviye) büyük olmalı') })
  if (most > 0n && most < min) issues.push({ path: 'maxQty', message: __('en az sipariş miktarından küçük olamaz') })
  if (most > 0n && most < multiple) issues.push({ path: 'maxQty', message: __('kat miktarından küçük olamaz') })
  return issues
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readPlanningRuleInput(r: InputReader): PlanningRuleInput {
  const variantId = r.text('variantId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const warehouseId = r.text('warehouseId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const procurement = r.text('procurement', { required: true, pattern: /^(auto|produce|buy)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const method = r.text('method', { required: true, pattern: /^(lot_for_lot|fixed|period|min_max|manual)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const fixedQty = r.text('fixedQty', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const periodDays = r.int('periodDays', { min: 0 })
  const minQty = r.text('minQty', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const multipleQty = r.text('multipleQty', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const maxQty = r.text('maxQty', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const safetyStock = r.text('safetyStock', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const maxStock = r.text('maxStock', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const leadDays = r.int('leadDays', { min: 0 })
  const marginDays = r.int('marginDays', { min: 0 })
  for (const [path, value] of Object.entries({ fixedQty, minQty, multipleQty, maxQty, safetyStock, maxStock }))
    if (value && (!isDecimal(value, QTY) || parse(value, QTY) < 0n)) r.issues.push({ path, message: __('eksi olamaz, en çok 3 ondalık') })
  if (!r.issues.length) r.issues.push(...ruleProblems({ method, fixedQty, periodDays, minQty, multipleQty, maxQty, safetyStock, maxStock }))
  const active = r.bool('active') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    variantId: variantId as string,
    ...(warehouseId !== undefined ? { warehouseId } : {}),
    procurement: procurement as PlanningRuleProcurement,
    method: method as PlanningRuleMethod,
    ...(fixedQty !== undefined ? { fixedQty } : {}),
    ...(periodDays !== undefined ? { periodDays } : {}),
    ...(minQty !== undefined ? { minQty } : {}),
    ...(multipleQty !== undefined ? { multipleQty } : {}),
    ...(maxQty !== undefined ? { maxQty } : {}),
    ...(safetyStock !== undefined ? { safetyStock } : {}),
    ...(maxStock !== undefined ? { maxStock } : {}),
    ...(leadDays !== undefined ? { leadDays } : {}),
    ...(marginDays !== undefined ? { marginDays } : {}),
    active,
    notes,
  }
}

const columnsOf = (input: PlanningRuleInput) => ({
    variant_id: input.variantId,
    warehouse_id: input.warehouseId ?? null,
    procurement: input.procurement,
    method: input.method,
    fixed_qty: input.fixedQty ?? null,
    period_days: input.periodDays ?? null,
    min_qty: input.minQty ?? null,
    multiple_qty: input.multipleQty ?? null,
    max_qty: input.maxQty ?? null,
    safety_stock: input.safetyStock ?? null,
    max_stock: input.maxStock ?? null,
    lead_days: input.leadDays ?? null,
    margin_days: input.marginDays ?? null,
    active: input.active ? 1 : 0,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/planning-rule-refs.ts). */
export interface PlanningRuleRefs {
  variantId(id: string): Promise<unknown>
  warehouseId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: PlanningRuleRefs, input: PlanningRuleInput, before?: PlanningRuleRow) {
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

/** Bir ürünün bir depoda (ya da bütün depolarda) tek kuralı olur. */
async function assertUnique(table: ScopedTable<PlanningRuleRow>, input: PlanningRuleInput, selfId?: string) {
  const same = (await table.find({ variant_id: input.variantId })).find((r) => r.warehouse_id === (input.warehouseId ?? null) && r.id !== selfId)
  if (same) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'variantId', message: input.warehouseId ? __('bu ürünün bu depoda kuralı var') : __('bu ürünün bütün depolar için kuralı var') }])
}

export function planningRuleQueryHandlers(table: ScopedTable<PlanningRuleRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, PlanningRuleDto[]> = {
    query: ListPlanningRules,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toPlanningRule)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<PlanningRuleDto>> = {
    query: PagePlanningRules,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { variantId: 'variant_id', warehouseId: 'warehouse_id' }
      )
      return { ...found, rows: found.rows.map(toPlanningRule) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PlanningRuleDto> = {
    query: GetPlanningRule,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Planlama kuralı bulunamadı.'))
      return toPlanningRule(row)
    },
  }
  return [list, page, get]
}

export function planningRuleCommandHandlers(table: ScopedTable<PlanningRuleRow>, refs: PlanningRuleRefs) {
  const create: CommandHandlerRegistration<PlanningRuleInput, PlanningRuleDto> = {
    command: CreatePlanningRule,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readPlanningRuleInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertUnique(table, input)
      const now = ctx.now().toISOString()
      const row: PlanningRuleRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toPlanningRule(row)
    },
  }

  const update: CommandHandlerRegistration<PlanningRuleInput & { id: string; version: number }, PlanningRuleDto> = {
    command: UpdatePlanningRule,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readPlanningRuleInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Planlama kuralı bulunamadı.'))
      await assertRefs(refs, input, before)
      await assertUnique(table, input, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toPlanningRule({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePlanningRule,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Planlama kuralı bulunamadı.'))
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
