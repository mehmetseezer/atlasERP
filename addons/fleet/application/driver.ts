/**
 * Sürücüler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateDriver,
  DeleteDriver,
  GetDriver,
  ListDrivers,
  PageDrivers,
  UpdateDriver,
  type DriverLicenseClass,
  type DriverDto,
  type DriverInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type DriverRow = {
  id: string
  company_id: string
  name: string
  employee_id: string
  user_id: string | null
  phone: string
  license_class: string | null
  license_valid_to: string | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.driver.read' } as const
const CREATE = { permission: 'fleet.driver.create' } as const
const UPDATE = { permission: 'fleet.driver.update' } as const
const DELETE = { permission: 'fleet.driver.delete' } as const
const RESOURCE = 'fleet.driver'
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toDriver(r: DriverRow): DriverDto {
  return {
    id: r.id,
    name: r.name,
    employeeId: r.employee_id,
    userId: r.user_id,
    phone: r.phone,
    licenseClass: r.license_class as DriverLicenseClass | null,
    licenseValidTo: r.license_valid_to,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readDriverInput(r: InputReader): DriverInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const employeeId = r.text('employeeId', { max: 200 }) ?? ''
  const userId = r.text('userId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const phone = r.text('phone', { max: 200 }) ?? ''
  const licenseClass = r.text('licenseClass', { pattern: /^(M|A1|A2|A|B1|B|BE|C1|C1E|C|CE|D1|D1E|D|DE|F|G)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const licenseValidTo = r.text('licenseValidTo', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const active = r.bool('active') ?? true
  return {
    name,
    employeeId,
    ...(userId !== undefined ? { userId } : {}),
    phone,
    ...(licenseClass !== undefined ? { licenseClass: licenseClass as DriverLicenseClass } : {}),
    ...(licenseValidTo !== undefined ? { licenseValidTo } : {}),
    active,
  }
}

const columnsOf = (input: DriverInput) => ({
    name: input.name,
    employee_id: input.employeeId ?? '',
    user_id: input.userId ?? null,
    phone: input.phone ?? '',
    license_class: input.licenseClass ?? null,
    license_valid_to: input.licenseValidTo ?? null,
    active: input.active ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/driver-refs.ts). */
export interface DriverRefs {
  userId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: DriverRefs, input: DriverInput, before?: DriverRow) {
  const links = [
    { path: 'userId', value: input.userId, old: before?.user_id, find: refs.userId },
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

export function driverQueryHandlers(table: ScopedTable<DriverRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, DriverDto[]> = {
    query: ListDrivers,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toDriver)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<DriverDto>> = {
    query: PageDrivers,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { name: 'name', employeeId: 'employee_id', userId: 'user_id', phone: 'phone' }
      )
      return { ...found, rows: found.rows.map(toDriver) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, DriverDto> = {
    query: GetDriver,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Sürücü bulunamadı.'))
      return toDriver(row)
    },
  }
  return [list, page, get]
}

export function driverCommandHandlers(table: ScopedTable<DriverRow>, refs: DriverRefs, rules: RecordRules<DriverInput, DriverRow>) {
  const create: CommandHandlerRegistration<DriverInput, DriverDto> = {
    command: CreateDriver,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readDriverInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: DriverRow = {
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
      return toDriver(row)
    },
  }

  const update: CommandHandlerRegistration<DriverInput & { id: string; version: number }, DriverDto> = {
    command: UpdateDriver,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readDriverInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Sürücü bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: DriverRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, before.id)
      return toDriver(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteDriver,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Sürücü bulunamadı.'))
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
