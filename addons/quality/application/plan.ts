/**
 * Kontrol planları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  auditDiff,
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
  CreatePlan,
  DeletePlan,
  GetPlan,
  ListPlans,
  PagePlans,
  UpdatePlan,
  type PlanTrigger,
  type PlanSampling,
  type PlanDto,
  type PlanDetailDto,
  type PlanDocumentInput,
  type PlanInput,
} from '../contracts/index.ts'
import { planProblems } from '../domain/plan.ts'
import { findPlanLines, readPlanLines, savePlanLines } from './plan-line.ts'
import type { QualityDeps } from './deps.ts'
import { assertOnlyPlan } from './plan-match.ts'
import type { PlanLineRow, PlanRow } from './rows.ts'

const READ = { permission: 'quality.plan.read' } as const
const CREATE = { permission: 'quality.plan.create' } as const
const UPDATE = { permission: 'quality.plan.update' } as const
const DELETE = { permission: 'quality.plan.delete' } as const
const RESOURCE = 'quality.plan'
const CODE = /^[A-Z0-9_-]+$/
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toPlan(r: PlanRow): PlanDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    trigger: r.trigger as PlanTrigger,
    productId: r.product_id,
    categoryId: r.category_id,
    supplierId: r.supplier_id,
    workcenterId: r.workcenter_id,
    sampling: r.sampling as PlanSampling,
    sampleValue: r.sample_value,
    aqlTableId: r.aql_table_id,
    blocksShipment: r.blocks_shipment === 1,
    inspectorId: r.inspector_id,
    rejectNotifyId: r.reject_notify_id,
    certificateNo: r.certificate_no,
    notes: r.notes,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readPlanInput(r: InputReader): PlanInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const trigger = r.text('trigger', { required: true, pattern: /^(receipt|operation|delivery|manual)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const productId = r.text('productId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const categoryId = r.text('categoryId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const supplierId = r.text('supplierId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const workcenterId = r.text('workcenterId', { max: 200 }) ?? ''
  const sampling = r.text('sampling', { required: true, pattern: /^(all|fixed|percent|aql)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const sampleValue = r.text('sampleValue', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('sampleValue', sampleValue, { min: '0.001' })
  const aqlTableId = r.text('aqlTableId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const blocksShipment = r.bool('blocksShipment') ?? true
  const inspectorId = r.text('inspectorId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const rejectNotifyId = r.text('rejectNotifyId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const certificateNo = r.text('certificateNo', { max: 200 }) ?? ''
  const notes = r.text('notes', { max: 2000 }) ?? ''
  const active = r.bool('active') ?? true
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    supplierId: ['receipt', 'manual'].includes(trigger ?? ''),
    workcenterId: ['operation'].includes(trigger ?? ''),
    sampleValue: ['fixed', 'percent'].includes(sampling ?? ''),
    aqlTableId: ['aql'].includes(sampling ?? ''),
  }
  if (productId && categoryId) r.issues.push({ path: 'categoryId', message: __('ürün ya da kategoriden yalnızca birini seçin') })
  if (trigger && trigger !== 'manual' && !productId && !categoryId) r.issues.push({ path: 'productId', message: __('ürün ya da kategori seçin') })
  if (sampling === 'percent' && Number(sampleValue) > 100) r.issues.push({ path: 'sampleValue', message: __('en çok 100') })
  if (shown.sampleValue && !sampleValue) r.issues.push({ path: 'sampleValue', message: __('zorunlu') })
  if (shown.aqlTableId && !aqlTableId) r.issues.push({ path: 'aqlTableId', message: __('zorunlu') })
  return {
    code,
    name,
    trigger: trigger as PlanTrigger,
    ...(productId !== undefined ? { productId } : {}),
    ...(categoryId !== undefined ? { categoryId } : {}),
    ...(shown.supplierId && supplierId !== undefined ? { supplierId } : {}),
    workcenterId: shown.workcenterId ? workcenterId : '',
    sampling: sampling as PlanSampling,
    ...(shown.sampleValue && sampleValue !== undefined ? { sampleValue } : {}),
    ...(shown.aqlTableId && aqlTableId !== undefined ? { aqlTableId } : {}),
    blocksShipment,
    ...(inspectorId !== undefined ? { inspectorId } : {}),
    ...(rejectNotifyId !== undefined ? { rejectNotifyId } : {}),
    certificateNo,
    notes,
    active,
  }
}

const columnsOf = (input: PlanInput) => ({
    code: input.code,
    name: input.name,
    trigger: input.trigger,
    product_id: input.productId ?? null,
    category_id: input.categoryId ?? null,
    supplier_id: input.supplierId ?? null,
    workcenter_id: input.workcenterId ?? '',
    sampling: input.sampling,
    sample_value: input.sampleValue ?? null,
    aql_table_id: input.aqlTableId ?? null,
    blocks_shipment: input.blocksShipment ? 1 : 0,
    inspector_id: input.inspectorId ?? null,
    reject_notify_id: input.rejectNotifyId ?? null,
    certificate_no: input.certificateNo ?? '',
    notes: input.notes ?? '',
    active: input.active ? 1 : 0,
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends PlanInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<PlanRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/plan-refs.ts). */
export interface PlanRefs {
  productId(id: string): Promise<unknown>
  categoryId(id: string): Promise<unknown>
  supplierId(id: string): Promise<unknown>
  aqlTableId(id: string): Promise<unknown>
  inspectorId(id: string): Promise<unknown>
  rejectNotifyId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: PlanRefs, input: PlanInput, before?: PlanRow) {
  const links = [
    { path: 'productId', value: input.productId, old: before?.product_id, find: refs.productId },
    { path: 'categoryId', value: input.categoryId, old: before?.category_id, find: refs.categoryId },
    { path: 'supplierId', value: input.supplierId, old: before?.supplier_id, find: refs.supplierId },
    { path: 'aqlTableId', value: input.aqlTableId, old: before?.aql_table_id, find: refs.aqlTableId },
    { path: 'inspectorId', value: input.inspectorId, old: before?.inspector_id, find: refs.inspectorId },
    { path: 'rejectNotifyId', value: input.rejectNotifyId, old: before?.reject_notify_id, find: refs.rejectNotifyId },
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

/** Geçmişte görünen alan farkı */
export const planChanges = (before: PlanRow, after: PlanRow) =>
  auditDiff({ ...toPlan(before) }, { ...toPlan(after) }, ['code', 'name', 'trigger', 'productId', 'categoryId', 'supplierId', 'workcenterId', 'sampling', 'sampleValue', 'aqlTableId', 'blocksShipment', 'inspectorId', 'rejectNotifyId', 'certificateNo', 'notes', 'active'])

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<PlanLineRow>, row: PlanRow): Promise<PlanDetailDto> {
  return { ...toPlan(row), lines: await findPlanLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/plan.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof planProblems>[0]) {
  const problems = planProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

export function planQueryHandlers(table: ScopedTable<PlanRow>, lines: ScopedTable<PlanLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, PlanDto[]> = {
    query: ListPlans,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toPlan)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<PlanDto>> = {
    query: PagePlans,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', productId: 'product_id', categoryId: 'category_id', supplierId: 'supplier_id' }
      )
      return { ...found, rows: found.rows.map(toPlan) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PlanDetailDto> = {
    query: GetPlan,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kontrol planı bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function planCommandHandlers(deps: QualityDeps, refs: PlanRefs) {
  const { plans: table, planLines: lines } = deps.t
  const create: CommandHandlerRegistration<PlanDocumentInput, PlanDetailDto> = {
    command: CreatePlan,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom({ ...readPlanInput(r), lines: readPlanLines(input, r) }, input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      assertComplete(input.lines)
      await assertOnlyPlan(deps, columnsOf(input))
      const now = ctx.now().toISOString()
      const row: PlanRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await savePlanLines(lines, ctx, row.id, input.lines)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<PlanDocumentInput & { id: string; version: number }, PlanDetailDto> = {
    command: UpdatePlan,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom({ ...readPlanInput(r), lines: readPlanLines(input, r) }, input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kontrol planı bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      assertComplete(input.lines)
      await assertOnlyPlan(deps, columnsOf(input), before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await savePlanLines(lines, ctx, before.id, input.lines)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: PlanRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, planChanges(before, after))
      return detail(lines, after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePlan,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kontrol planı bulunamadı.'))
      try {
        await lines.delete({ plan_id: row.id })
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
