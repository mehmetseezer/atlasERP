/**
 * Vardiya atamaları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  matchesAny,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreateShiftAssignment,
  DeleteShiftAssignment,
  GetShiftAssignment,
  ListShiftAssignments,
  PageShiftAssignments,
  UpdateShiftAssignment,
  type ShiftAssignmentDto,
  type ShiftAssignmentInput,
} from '../contracts/index.ts'
import { assertAssignment } from './staff-record-rules.ts'
import { staffScope, type Viewer } from './people.ts'
import type { ShiftAssignmentRow, PeopleTables } from './rows.ts'

export type { ShiftAssignmentRow } from './rows.ts'

const READ = { permission: 'hr.shift-assignment.read' } as const
const CREATE = { permission: 'hr.shift-assignment.create' } as const
const UPDATE = { permission: 'hr.shift-assignment.update' } as const
const DELETE = { permission: 'hr.shift-assignment.delete' } as const
const RESOURCE = 'hr.shift-assignment'
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toShiftAssignment(r: ShiftAssignmentRow): ShiftAssignmentDto {
  return {
    id: r.id,
    employeeId: r.employee_id,
    shiftId: r.shift_id,
    startDate: r.start_date,
    endDate: r.end_date,
    plannedByUserId: r.planned_by_user_id,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readShiftAssignmentInput(r: InputReader): ShiftAssignmentInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const shiftId = r.text('shiftId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const startDate = r.text('startDate', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const endDate = r.text('endDate', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const plannedByUserId = r.text('plannedByUserId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 200 }) ?? ''
  return {
    employeeId: employeeId as string,
    shiftId: shiftId as string,
    startDate: startDate as string,
    ...(endDate !== undefined ? { endDate } : {}),
    ...(plannedByUserId !== undefined ? { plannedByUserId } : {}),
    notes,
  }
}

const columnsOf = (input: ShiftAssignmentInput) => ({
    employee_id: input.employeeId,
    shift_id: input.shiftId,
    start_date: input.startDate,
    end_date: input.endDate ?? null,
    planned_by_user_id: input.plannedByUserId ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/shift-assignment-refs.ts). */
export interface ShiftAssignmentRefs {
  employeeId(id: string): Promise<unknown>
  shiftId(id: string): Promise<unknown>
  plannedByUserId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: ShiftAssignmentRefs, input: ShiftAssignmentInput, before?: ShiftAssignmentRow, me?: string | null) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
    { path: 'shiftId', value: input.shiftId, old: before?.shift_id, find: refs.shiftId },
    { path: 'plannedByUserId', value: input.plannedByUserId, old: before?.planned_by_user_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.plannedByUserId(id)) },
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

const READ_ALL = 'hr.shift-assignment.read-all'

/**
 * Kayıt kuralı: hr.shift-assignment.read-all izni olmayan kullanıcı kendisinin ve ekibinin kayıtlarını görür; başkasının
 * kaydı yokmuş gibi davranılır (404).
 */
async function shiftAssignmentScope(ctx: Viewer, people: PeopleTables): Promise<Array<TableFilter<ShiftAssignmentRow>>> {
  const team = await staffScope(ctx, people, READ_ALL)
  if (!team) return [{}]
  return [{ employee_id: { in: team } }]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleShiftAssignment(ctx: Viewer, people: PeopleTables): Promise<(row: Pick<ShiftAssignmentRow, 'employee_id'>) => boolean> {
  const scope = await shiftAssignmentScope(ctx, people)
  return (row) => matchesAny<ShiftAssignmentRow>(scope, row)
}


/** Kayıt yalnızca görülebilen personele açılır; başkası bulunamaz. */
async function assertStaff(ctx: Viewer, people: PeopleTables, input: Pick<ShiftAssignmentInput, 'employeeId'>) {
  if (!(await visibleShiftAssignment(ctx, people))({ employee_id: input.employeeId }))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'employeeId', message: __('kayıt bulunamadı') }])
}

/** Geçmişte görünen alan farkı */
export const shiftAssignmentChanges = (before: ShiftAssignmentRow, after: ShiftAssignmentRow) =>
  auditDiff({ ...toShiftAssignment(before) }, { ...toShiftAssignment(after) }, ['employeeId', 'shiftId', 'startDate', 'endDate', 'plannedByUserId', 'notes'])

export function shiftAssignmentQueryHandlers(people: PeopleTables, table: ScopedTable<ShiftAssignmentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ShiftAssignmentDto[]> = {
    query: ListShiftAssignments,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['start_date', 'desc']] })).filter(await visibleShiftAssignment(ctx, people)).map(toShiftAssignment)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ShiftAssignmentDto>> = {
    query: PageShiftAssignments,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await shiftAssignmentScope(ctx, people)], views: { mine: [{ planned_by_user_id: ctx.principal?.userId ?? '' }] }, orderBy: [['start_date', 'desc']] },
        grid,
        { employeeId: 'employee_id', shiftId: 'shift_id' }
      )
      return { ...found, rows: found.rows.map(toShiftAssignment) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ShiftAssignmentDto> = {
    query: GetShiftAssignment,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleShiftAssignment(ctx, people))(row)) throw new NotFoundError(__('Vardiya ataması bulunamadı.'))
      return toShiftAssignment(row)
    },
  }
  return [list, page, get]
}

export function shiftAssignmentCommandHandlers(people: PeopleTables, table: ScopedTable<ShiftAssignmentRow>, refs: ShiftAssignmentRefs) {
  const create: CommandHandlerRegistration<ShiftAssignmentInput, ShiftAssignmentDto> = {
    command: CreateShiftAssignment,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readShiftAssignmentInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      await assertStaff(ctx, people, input)
      await assertAssignment(people, table, input)
      const now = ctx.now().toISOString()
      const row: ShiftAssignmentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toShiftAssignment(row)
    },
  }

  const update: CommandHandlerRegistration<ShiftAssignmentInput & { id: string; version: number }, ShiftAssignmentDto> = {
    command: UpdateShiftAssignment,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readShiftAssignmentInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleShiftAssignment(ctx, people))(before)) throw new NotFoundError(__('Vardiya ataması bulunamadı.'))
      await assertRefs(refs, input, before, ctx.principal?.userId)
      await assertStaff(ctx, people, input)
      await assertAssignment(people, table, input, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ShiftAssignmentRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, shiftAssignmentChanges(before, after))
      return toShiftAssignment(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteShiftAssignment,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleShiftAssignment(ctx, people))(row)) throw new NotFoundError(__('Vardiya ataması bulunamadı.'))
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
