/**
 * Sürücü atamaları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  matchesAny,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreateAssignment,
  DeleteAssignment,
  GetAssignment,
  ListAssignments,
  PageAssignments,
  UpdateAssignment,
  type AssignmentDto,
  type AssignmentInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type AssignmentRow = {
  id: string
  company_id: string
  vehicle_id: string
  driver_id: string
  driver_user_id: string | null
  starts_on: string
  start_km: number
  ends_on: string | null
  end_km: number | null
  note: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.assignment.read' } as const
const CREATE = { permission: 'fleet.assignment.create' } as const
const UPDATE = { permission: 'fleet.assignment.update' } as const
const DELETE = { permission: 'fleet.assignment.delete' } as const
const RESOURCE = 'fleet.assignment'
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toAssignment(r: AssignmentRow): AssignmentDto {
  return {
    id: r.id,
    vehicleId: r.vehicle_id,
    driverId: r.driver_id,
    driverUserId: r.driver_user_id,
    startsOn: r.starts_on,
    startKm: r.start_km,
    endsOn: r.ends_on,
    endKm: r.end_km,
    note: r.note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readAssignmentInput(r: InputReader): AssignmentInput {
  const vehicleId = r.text('vehicleId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const driverId = r.text('driverId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const startsOn = r.text('startsOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const startKm = r.int('startKm', { required: true, min: 0 })
  const endsOn = r.text('endsOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const endKm = r.int('endKm', { min: 0 })
  const note = r.text('note', { max: 200 }) ?? ''
  return {
    vehicleId: vehicleId as string,
    driverId: driverId as string,
    startsOn: startsOn as string,
    startKm: startKm as number,
    ...(endsOn !== undefined ? { endsOn } : {}),
    ...(endKm !== undefined ? { endKm } : {}),
    note,
  }
}

const columnsOf = (input: AssignmentInput) => ({
    vehicle_id: input.vehicleId,
    driver_id: input.driverId,
    starts_on: input.startsOn,
    start_km: input.startKm,
    ends_on: input.endsOn ?? null,
    end_km: input.endKm ?? null,
    note: input.note ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/assignment-refs.ts). */
export interface AssignmentRefs {
  vehicleId(id: string): Promise<unknown>
  driverId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: AssignmentRefs, input: AssignmentInput, before?: AssignmentRow) {
  const links = [
    { path: 'vehicleId', value: input.vehicleId, old: before?.vehicle_id, find: refs.vehicleId },
    { path: 'driverId', value: input.driverId, old: before?.driver_id, find: refs.driverId },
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

const READ_ALL = 'fleet.assignment.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": fleet.assignment.read-all izni olmayan kullanıcı yalnızca kendisinin kayıtları
 * görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function assignmentScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<AssignmentRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [...(me ? [{ driver_user_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleAssignment(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<AssignmentRow, 'driver_user_id'>) => boolean> {
  const scope = await assignmentScope(ctx)
  return (row) => matchesAny<AssignmentRow>(scope, row)
}

export function assignmentQueryHandlers(table: ScopedTable<AssignmentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, AssignmentDto[]> = {
    query: ListAssignments,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['starts_on', 'desc'], ['created_at', 'desc']] })).filter(await visibleAssignment(ctx)).map(toAssignment)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<AssignmentDto>> = {
    query: PageAssignments,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await assignmentScope(ctx)], views: { mine: [{ driver_user_id: ctx.principal?.userId ?? '' }] }, orderBy: [['starts_on', 'desc'], ['created_at', 'desc']] },
        grid,
        { vehicleId: 'vehicle_id', driverId: 'driver_id', driverUserId: 'driver_user_id' }
      )
      return { ...found, rows: found.rows.map(toAssignment) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AssignmentDto> = {
    query: GetAssignment,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleAssignment(ctx))(row)) throw new NotFoundError(__('Sürücü ataması bulunamadı.'))
      return toAssignment(row)
    },
  }
  return [list, page, get]
}

export function assignmentCommandHandlers(table: ScopedTable<AssignmentRow>, refs: AssignmentRefs, rules: RecordRules<AssignmentInput, AssignmentRow>) {
  const create: CommandHandlerRegistration<AssignmentInput, AssignmentDto> = {
    command: CreateAssignment,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readAssignmentInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: AssignmentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        driver_user_id: null,
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toAssignment(row)
    },
  }

  const update: CommandHandlerRegistration<AssignmentInput & { id: string; version: number }, AssignmentDto> = {
    command: UpdateAssignment,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readAssignmentInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleAssignment(ctx))(before)) throw new NotFoundError(__('Sürücü ataması bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: AssignmentRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, before.id)
      return toAssignment(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteAssignment,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleAssignment(ctx))(row)) throw new NotFoundError(__('Sürücü ataması bulunamadı.'))
      await rules.remove?.(row, ctx)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await rules.removed?.(row, ctx)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
