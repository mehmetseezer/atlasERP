/**
 * Hasar ve cezalar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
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
  CreateIncident,
  DeleteIncident,
  GetIncident,
  ListIncidents,
  PageIncidents,
  UpdateIncident,
  type IncidentType,
  type IncidentDto,
  type IncidentInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'
import { signalIncident } from './incident-signals.ts'

export type IncidentRow = {
  id: string
  company_id: string
  number: string
  vehicle_id: string
  type: string
  occurred_on: string
  driver_id: string | null
  driver_user_id: string | null
  amount: string | null
  reference_no: string
  due_on: string | null
  charged_to_driver: number
  location: string
  description: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.incident.read' } as const
const CREATE = { permission: 'fleet.incident.create' } as const
const UPDATE = { permission: 'fleet.incident.update' } as const
const DELETE = { permission: 'fleet.incident.delete' } as const
const RESOURCE = 'fleet.incident'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const IncidentSequence = translated({
  code: RESOURCE,
  pattern: 'HC-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Hasar ve ceza',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toIncident(r: IncidentRow): IncidentDto {
  return {
    id: r.id,
    number: r.number,
    vehicleId: r.vehicle_id,
    type: r.type as IncidentType,
    occurredOn: r.occurred_on,
    driverId: r.driver_id,
    driverUserId: r.driver_user_id,
    amount: r.amount,
    referenceNo: r.reference_no,
    dueOn: r.due_on,
    chargedToDriver: r.charged_to_driver === 1,
    location: r.location,
    description: r.description,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readIncidentInput(r: InputReader): IncidentInput {
  const vehicleId = r.text('vehicleId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const type = r.text('type', { required: true, pattern: /^(accident|damage|fine)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const occurredOn = r.text('occurredOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const driverId = r.text('driverId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const amount = r.text('amount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  const referenceNo = r.text('referenceNo', { max: 200 }) ?? ''
  const dueOn = r.text('dueOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const chargedToDriver = r.bool('chargedToDriver') ?? false
  const location = r.text('location', { max: 200 }) ?? ''
  const description = r.text('description', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    dueOn: ['fine'].includes(type ?? ''),
  }
  return {
    vehicleId: vehicleId as string,
    type: type as IncidentType,
    occurredOn: occurredOn as string,
    ...(driverId !== undefined ? { driverId } : {}),
    ...(amount !== undefined ? { amount } : {}),
    referenceNo,
    ...(shown.dueOn && dueOn !== undefined ? { dueOn } : {}),
    chargedToDriver,
    location,
    description,
  }
}

const columnsOf = (input: IncidentInput) => ({
    vehicle_id: input.vehicleId,
    type: input.type,
    occurred_on: input.occurredOn,
    driver_id: input.driverId ?? null,
    amount: input.amount ?? null,
    reference_no: input.referenceNo ?? '',
    due_on: input.dueOn ?? null,
    charged_to_driver: input.chargedToDriver ? 1 : 0,
    location: input.location ?? '',
    description: input.description ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/incident-refs.ts). */
export interface IncidentRefs {
  vehicleId(id: string): Promise<unknown>
  driverId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: IncidentRefs, input: IncidentInput, before?: IncidentRow) {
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

const READ_ALL = 'fleet.incident.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": fleet.incident.read-all izni olmayan kullanıcı yalnızca kendisinin kayıtları
 * görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function incidentScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<IncidentRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [...(me ? [{ driver_user_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleIncident(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<IncidentRow, 'driver_user_id'>) => boolean> {
  const scope = await incidentScope(ctx)
  return (row) => matchesAny<IncidentRow>(scope, row)
}

/** Geçmişte görünen alan farkı */
export const incidentChanges = (before: IncidentRow, after: IncidentRow) =>
  auditDiff({ ...toIncident(before) }, { ...toIncident(after) }, ['vehicleId', 'type', 'occurredOn', 'driverId', 'driverUserId', 'amount', 'referenceNo', 'dueOn', 'chargedToDriver', 'location', 'description'])

export function incidentQueryHandlers(table: ScopedTable<IncidentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, IncidentDto[]> = {
    query: ListIncidents,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['occurred_on', 'desc'], ['created_at', 'desc']] })).filter(await visibleIncident(ctx)).map(toIncident)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<IncidentDto>> = {
    query: PageIncidents,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await incidentScope(ctx)], views: { mine: [{ driver_user_id: ctx.principal?.userId ?? '' }] }, orderBy: [['occurred_on', 'desc'], ['created_at', 'desc']] },
        grid,
        { number: 'number', vehicleId: 'vehicle_id', driverId: 'driver_id', driverUserId: 'driver_user_id' }
      )
      return { ...found, rows: found.rows.map(toIncident) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, IncidentDto> = {
    query: GetIncident,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleIncident(ctx))(row)) throw new NotFoundError(__('Hasar ve ceza bulunamadı.'))
      return toIncident(row)
    },
  }
  return [list, page, get]
}

export function incidentCommandHandlers(table: ScopedTable<IncidentRow>, refs: IncidentRefs, rules: RecordRules<IncidentInput, IncidentRow>) {
  const create: CommandHandlerRegistration<IncidentInput, IncidentDto> = {
    command: CreateIncident,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readIncidentInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: IncidentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(IncidentSequence.code),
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
      await signalIncident(ctx, 'create', toIncident(row))
      return toIncident(row)
    },
  }

  const update: CommandHandlerRegistration<IncidentInput & { id: string; version: number }, IncidentDto> = {
    command: UpdateIncident,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readIncidentInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleIncident(ctx))(before)) throw new NotFoundError(__('Hasar ve ceza bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: IncidentRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, incidentChanges(before, after))
      await signalIncident(ctx, 'update', toIncident(after), toIncident(before))
      return toIncident(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteIncident,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleIncident(ctx))(row)) throw new NotFoundError(__('Hasar ve ceza bulunamadı.'))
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
