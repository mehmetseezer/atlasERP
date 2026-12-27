/**
 * Değişken girişler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateAdjustment,
  DeleteAdjustment,
  GetAdjustment,
  ListAdjustments,
  PageAdjustments,
  UpdateAdjustment,
  type AdjustmentDto,
  type AdjustmentInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type AdjustmentRow = {
  id: string
  company_id: string
  period_id: string
  employee_id: string
  item_id: string
  amount: string
  note: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.adjustment.read' } as const
const CREATE = { permission: 'payroll.adjustment.create' } as const
const UPDATE = { permission: 'payroll.adjustment.update' } as const
const DELETE = { permission: 'payroll.adjustment.delete' } as const
const RESOURCE = 'payroll.adjustment'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toAdjustment(r: AdjustmentRow): AdjustmentDto {
  return {
    id: r.id,
    periodId: r.period_id,
    employeeId: r.employee_id,
    itemId: r.item_id,
    amount: r.amount,
    note: r.note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readAdjustmentInput(r: InputReader): AdjustmentInput {
  const periodId = r.text('periodId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const itemId = r.text('itemId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0.01' })
  const note = r.text('note', { max: 200 }) ?? ''
  return {
    periodId: periodId as string,
    employeeId: employeeId as string,
    itemId: itemId as string,
    amount: amount as string,
    note,
  }
}

const columnsOf = (input: AdjustmentInput) => ({
    period_id: input.periodId,
    employee_id: input.employeeId,
    item_id: input.itemId,
    amount: input.amount,
    note: input.note ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/adjustment-refs.ts). */
export interface AdjustmentRefs {
  periodId(id: string): Promise<unknown>
  employeeId(id: string): Promise<unknown>
  itemId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: AdjustmentRefs, input: AdjustmentInput, before?: AdjustmentRow) {
  const links = [
    { path: 'periodId', value: input.periodId, old: before?.period_id, find: refs.periodId },
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
    { path: 'itemId', value: input.itemId, old: before?.item_id, find: refs.itemId },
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
export const adjustmentChanges = (before: AdjustmentRow, after: AdjustmentRow) =>
  auditDiff({ ...toAdjustment(before) }, { ...toAdjustment(after) }, ['periodId', 'employeeId', 'itemId', 'amount', 'note'])

export function adjustmentQueryHandlers(table: ScopedTable<AdjustmentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, AdjustmentDto[]> = {
    query: ListAdjustments,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['note', 'asc']] })).map(toAdjustment)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<AdjustmentDto>> = {
    query: PageAdjustments,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['note', 'asc']] },
        grid,
        { periodId: 'period_id', employeeId: 'employee_id', itemId: 'item_id', note: 'note' }
      )
      return { ...found, rows: found.rows.map(toAdjustment) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AdjustmentDto> = {
    query: GetAdjustment,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Değişken giriş bulunamadı.'))
      return toAdjustment(row)
    },
  }
  return [list, page, get]
}

export function adjustmentCommandHandlers(table: ScopedTable<AdjustmentRow>, refs: AdjustmentRefs, rules: RecordRules<AdjustmentInput, AdjustmentRow>) {
  const create: CommandHandlerRegistration<AdjustmentInput, AdjustmentDto> = {
    command: CreateAdjustment,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readAdjustmentInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: AdjustmentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toAdjustment(row)
    },
  }

  const update: CommandHandlerRegistration<AdjustmentInput & { id: string; version: number }, AdjustmentDto> = {
    command: UpdateAdjustment,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readAdjustmentInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Değişken giriş bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: AdjustmentRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, adjustmentChanges(before, after))
      return toAdjustment(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteAdjustment,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Değişken giriş bulunamadı.'))
      await rules.remove?.(row)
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
