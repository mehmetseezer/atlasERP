/**
 * Dış şoförler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  pageInput,
  tablePage,
  keepSecret,
  maskSecret,
  normalizeSecret,
  readSecret,
  TEXT_FORMATS,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateCarrierDriver,
  DeleteCarrierDriver,
  GetCarrierDriver,
  ListCarrierDrivers,
  PageCarrierDrivers,
  RevealCarrierDriver,
  type CarrierDriverSecrets,
  UpdateCarrierDriver,
  type CarrierDriverLicenceClass,
  type CarrierDriverDto,
  type CarrierDriverInput,
} from '../contracts/index.ts'

import type { RecordRules } from './rules.ts'

export type CarrierDriverRow = {
  id: string
  company_id: string
  name: string
  carrier_id: string
  national_id: string
  phone: string
  licence_class: string | null
  active: number
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.carrier-driver.read' } as const
const CREATE = { permission: 'logistics.carrier-driver.create' } as const
const UPDATE = { permission: 'logistics.carrier-driver.update' } as const
const DELETE = { permission: 'logistics.carrier-driver.delete' } as const
const RESOURCE = 'logistics.carrier-driver'


export function toCarrierDriver(r: CarrierDriverRow): CarrierDriverDto {
  return {
    id: r.id,
    name: r.name,
    carrierId: r.carrier_id,
    nationalId: maskSecret(r.national_id, 'tckn'),
    phone: r.phone,
    licenceClass: r.licence_class as CarrierDriverLicenceClass | null,
    active: r.active === 1,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCarrierDriverInput(r: InputReader): CarrierDriverInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const carrierId = r.text('carrierId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const nationalId = readSecret(r, 'nationalId', { format: 'tckn' })
  const phone = r.text('phone', { max: 200, pattern: TEXT_FORMATS.phone.pattern, patternMessage: TEXT_FORMATS.phone.message }) ?? ''
  const licenceClass = r.text('licenceClass', { pattern: /^(B|BE|C1|C1E|C|CE)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const active = r.bool('active') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    name,
    carrierId: carrierId as string,
    nationalId,
    phone,
    ...(licenceClass !== undefined ? { licenceClass: licenceClass as CarrierDriverLicenceClass } : {}),
    active,
    notes,
  }
}

/** Maskeli gelen gizli alanda kayıttaki değer korunur. */
const columnsOf = (input: CarrierDriverInput, before?: CarrierDriverRow) => ({
    name: input.name,
    carrier_id: input.carrierId,
    national_id: keepSecret('nationalId', 'tckn', input.nationalId ?? '', before?.national_id),
    phone: input.phone ?? '',
    licence_class: input.licenceClass ?? null,
    active: input.active ? 1 : 0,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/carrier-driver-refs.ts). */
export interface CarrierDriverRefs {
  carrierId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: CarrierDriverRefs, input: CarrierDriverInput, before?: CarrierDriverRow) {
  const links = [
    { path: 'carrierId', value: input.carrierId, old: before?.carrier_id, find: refs.carrierId },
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

export function carrierDriverQueryHandlers(table: ScopedTable<CarrierDriverRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CarrierDriverDto[]> = {
    query: ListCarrierDrivers,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toCarrierDriver)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<CarrierDriverDto>> = {
    query: PageCarrierDrivers,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { name: 'name', carrierId: 'carrier_id', nationalId: ({ term }) => [{ national_id: normalizeSecret(term, 'tckn') }], phone: 'phone' }
      )
      return { ...found, rows: found.rows.map(toCarrierDriver) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CarrierDriverDto> = {
    query: GetCarrierDriver,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Dış şoför bulunamadı.'))
      return toCarrierDriver(row)
    },
  }
  return [list, page, get]
}

export function carrierDriverCommandHandlers(table: ScopedTable<CarrierDriverRow>, refs: CarrierDriverRefs, rules: RecordRules<CarrierDriverInput, CarrierDriverRow> = {}) {
  const create: CommandHandlerRegistration<CarrierDriverInput, CarrierDriverDto> = {
    command: CreateCarrierDriver,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readCarrierDriverInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write?.(input, ctx)
      const now = ctx.now().toISOString()
      const row: CarrierDriverRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toCarrierDriver(row)
    },
  }

  const update: CommandHandlerRegistration<CarrierDriverInput & { id: string; version: number }, CarrierDriverDto> = {
    command: UpdateCarrierDriver,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readCarrierDriverInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Dış şoför bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input, before), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: CarrierDriverRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id)
      return toCarrierDriver(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCarrierDriver,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Dış şoför bulunamadı.'))
      await rules.remove?.(row, ctx)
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

  const reveal: CommandHandlerRegistration<{ id: string }, CarrierDriverSecrets> = {
    command: RevealCarrierDriver,
    access: { permission: 'logistics.carrier-driver.reveal' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Dış şoför bulunamadı.'))
      ctx.audit.resource(RESOURCE, row.id)
      return { nationalId: row.national_id }
    },
  }

  return [create, update, remove, reveal]
}
