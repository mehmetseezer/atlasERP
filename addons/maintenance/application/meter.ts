/**
 * Sayaçlar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateMeter,
  DeleteMeter,
  GetMeter,
  ListMeters,
  PageMeters,
  UpdateMeter,
  type MeterUnit,
  type MeterDto,
  type MeterInput,
} from '../contracts/index.ts'

export type MeterRow = {
  id: string
  company_id: string
  equipment_id: string
  name: string
  unit: string
  current_value: string | null
  total_value: string | null
  last_read_on: string | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'maintenance.meter.read' } as const
const CREATE = { permission: 'maintenance.meter.create' } as const
const UPDATE = { permission: 'maintenance.meter.update' } as const
const DELETE = { permission: 'maintenance.meter.delete' } as const
const RESOURCE = 'maintenance.meter'


export function toMeter(r: MeterRow): MeterDto {
  return {
    id: r.id,
    equipmentId: r.equipment_id,
    name: r.name,
    unit: r.unit as MeterUnit,
    currentValue: r.current_value,
    totalValue: r.total_value,
    lastReadOn: r.last_read_on,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readMeterInput(r: InputReader): MeterInput {
  const equipmentId = r.text('equipmentId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const unit = r.text('unit', { required: true, pattern: /^(hour|km|piece|cycle)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const active = r.bool('active') ?? true
  return {
    equipmentId: equipmentId as string,
    name,
    unit: unit as MeterUnit,
    active,
  }
}

const columnsOf = (input: MeterInput) => ({
    equipment_id: input.equipmentId,
    name: input.name,
    unit: input.unit,
    active: input.active ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/meter-refs.ts). */
export interface MeterRefs {
  equipmentId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: MeterRefs, input: MeterInput, before?: MeterRow) {
  const links = [
    { path: 'equipmentId', value: input.equipmentId, old: before?.equipment_id, find: refs.equipmentId },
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

export function meterQueryHandlers(table: ScopedTable<MeterRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, MeterDto[]> = {
    query: ListMeters,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toMeter)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<MeterDto>> = {
    query: PageMeters,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { equipmentId: 'equipment_id', name: 'name' }
      )
      return { ...found, rows: found.rows.map(toMeter) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, MeterDto> = {
    query: GetMeter,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Sayaç bulunamadı.'))
      return toMeter(row)
    },
  }
  return [list, page, get]
}

export function meterCommandHandlers(table: ScopedTable<MeterRow>, refs: MeterRefs) {
  const create: CommandHandlerRegistration<MeterInput, MeterDto> = {
    command: CreateMeter,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readMeterInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: MeterRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        current_value: null,
        total_value: null,
        last_read_on: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toMeter(row)
    },
  }

  const update: CommandHandlerRegistration<MeterInput & { id: string; version: number }, MeterDto> = {
    command: UpdateMeter,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readMeterInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Sayaç bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toMeter({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteMeter,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Sayaç bulunamadı.'))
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
