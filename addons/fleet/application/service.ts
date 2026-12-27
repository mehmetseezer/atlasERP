/**
 * Servisler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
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
  CreateService,
  DeleteService,
  GetService,
  ListServices,
  PageServices,
  UpdateService,
  type ServiceDto,
  type ServiceInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type ServiceRow = {
  id: string
  company_id: string
  number: string
  vehicle_id: string
  driver_user_id: string | null
  type_id: string
  done_on: string
  odometer: number | null
  vendor_id: string
  cost: string | null
  description: string
  next_due_km: number | null
  next_due_on: string | null
  reminded_on: string | null
  bill_id: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.service.read' } as const
const CREATE = { permission: 'fleet.service.create' } as const
const UPDATE = { permission: 'fleet.service.update' } as const
const DELETE = { permission: 'fleet.service.delete' } as const
const RESOURCE = 'fleet.service'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ServiceSequence = translated({
  code: RESOURCE,
  pattern: 'SRV-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Servis kaydı',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toService(r: ServiceRow): ServiceDto {
  return {
    id: r.id,
    number: r.number,
    vehicleId: r.vehicle_id,
    driverUserId: r.driver_user_id,
    typeId: r.type_id,
    doneOn: r.done_on,
    odometer: r.odometer,
    vendorId: r.vendor_id,
    cost: r.cost,
    description: r.description,
    nextDueKm: r.next_due_km,
    nextDueOn: r.next_due_on,
    remindedOn: r.reminded_on,
    billId: r.bill_id,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readServiceInput(r: InputReader): ServiceInput {
  const vehicleId = r.text('vehicleId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const typeId = r.text('typeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const doneOn = r.text('doneOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const odometer = r.int('odometer', { min: 0 })
  const vendorId = r.text('vendorId', { max: 200 }) ?? ''
  const cost = r.text('cost', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('cost', cost, { min: '0' })
  const description = r.text('description', { max: 2000 }) ?? ''
  const nextDueKm = r.int('nextDueKm', { min: 0 })
  const nextDueOn = r.text('nextDueOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  return {
    vehicleId: vehicleId as string,
    typeId: typeId as string,
    doneOn: doneOn as string,
    ...(odometer !== undefined ? { odometer } : {}),
    vendorId,
    ...(cost !== undefined ? { cost } : {}),
    description,
    ...(nextDueKm !== undefined ? { nextDueKm } : {}),
    ...(nextDueOn !== undefined ? { nextDueOn } : {}),
  }
}

const columnsOf = (input: ServiceInput) => ({
    vehicle_id: input.vehicleId,
    type_id: input.typeId,
    done_on: input.doneOn,
    odometer: input.odometer ?? null,
    vendor_id: input.vendorId ?? '',
    cost: input.cost ?? null,
    description: input.description ?? '',
    next_due_km: input.nextDueKm ?? null,
    next_due_on: input.nextDueOn ?? null,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/service-refs.ts). */
export interface ServiceRefs {
  vehicleId(id: string): Promise<unknown>
  typeId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ServiceRefs, input: ServiceInput, before?: ServiceRow) {
  const links = [
    { path: 'vehicleId', value: input.vehicleId, old: before?.vehicle_id, find: refs.vehicleId },
    { path: 'typeId', value: input.typeId, old: before?.type_id, find: refs.typeId },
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

const READ_ALL = 'fleet.service.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": fleet.service.read-all izni olmayan kullanıcı yalnızca kendisinin kayıtları
 * görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function serviceScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<ServiceRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [...(me ? [{ driver_user_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleService(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<ServiceRow, 'driver_user_id'>) => boolean> {
  const scope = await serviceScope(ctx)
  return (row) => matchesAny<ServiceRow>(scope, row)
}

export function serviceQueryHandlers(table: ScopedTable<ServiceRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ServiceDto[]> = {
    query: ListServices,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['done_on', 'desc'], ['created_at', 'desc']] })).filter(await visibleService(ctx)).map(toService)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ServiceDto>> = {
    query: PageServices,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await serviceScope(ctx)], views: { mine: [{ driver_user_id: ctx.principal?.userId ?? '' }] }, orderBy: [['done_on', 'desc'], ['created_at', 'desc']] },
        grid,
        { number: 'number', vehicleId: 'vehicle_id', driverUserId: 'driver_user_id', typeId: 'type_id' }
      )
      return { ...found, rows: found.rows.map(toService) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ServiceDto> = {
    query: GetService,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleService(ctx))(row)) throw new NotFoundError(__('Servis kaydı bulunamadı.'))
      return toService(row)
    },
  }
  return [list, page, get]
}

export function serviceCommandHandlers(table: ScopedTable<ServiceRow>, refs: ServiceRefs, rules: RecordRules<ServiceInput, ServiceRow>) {
  const create: CommandHandlerRegistration<ServiceInput, ServiceDto> = {
    command: CreateService,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readServiceInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: ServiceRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ServiceSequence.code),
        ...columnsOf(input),
        driver_user_id: null,
        reminded_on: null,
        bill_id: '',
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toService(row)
    },
  }

  const update: CommandHandlerRegistration<ServiceInput & { id: string; version: number }, ServiceDto> = {
    command: UpdateService,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readServiceInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleService(ctx))(before)) throw new NotFoundError(__('Servis kaydı bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ServiceRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, before.id)
      return toService(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteService,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleService(ctx))(row)) throw new NotFoundError(__('Servis kaydı bulunamadı.'))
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
