/**
 * Ekipmanlar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateEquipment,
  DeleteEquipment,
  GetEquipment,
  ListEquipmentList,
  PageEquipmentList,
  UpdateEquipment,
  DownEquipment,
  MaintainEquipment,
  UpEquipment,
  RetireEquipment,
  RestoreEquipment,
  EquipmentMachine,
  type EquipmentStatus,
  type EquipmentCriticality,
  type EquipmentDto,
  type EquipmentInput,
} from '../contracts/index.ts'
import { assertManual, changeStatus } from './equipment-status.ts'
import type { MaintenanceDeps } from './rows.ts'

export type EquipmentRow = {
  id: string
  company_id: string
  code: string
  name: string
  type_id: string | null
  parent_id: string | null
  location: string
  criticality: string
  team_id: string | null
  workcenter_id: string
  asset_id: string
  manufacturer: string
  model: string
  serial_no: string
  commissioned_on: string | null
  warranty_until: string | null
  down_reason: string
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'maintenance.equipment.read' } as const
const CREATE = { permission: 'maintenance.equipment.create' } as const
const UPDATE = { permission: 'maintenance.equipment.update' } as const
const DELETE = { permission: 'maintenance.equipment.delete' } as const
const RESOURCE = 'maintenance.equipment'
const CODE = /^[A-Z0-9_-]+$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toEquipment(r: EquipmentRow): EquipmentDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    typeId: r.type_id,
    parentId: r.parent_id,
    location: r.location,
    criticality: r.criticality as EquipmentCriticality,
    teamId: r.team_id,
    workcenterId: r.workcenter_id,
    assetId: r.asset_id,
    manufacturer: r.manufacturer,
    model: r.model,
    serialNo: r.serial_no,
    commissionedOn: r.commissioned_on,
    warrantyUntil: r.warranty_until,
    downReason: r.down_reason,
    notes: r.notes,
    status: r.status as EquipmentStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readEquipmentInput(r: InputReader): EquipmentInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: 'büyük harf, rakam, - ve _' })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const typeId = r.text('typeId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const parentId = r.text('parentId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const location = r.text('location', { max: 200 }) ?? ''
  const criticality = r.text('criticality', { required: true, pattern: /^(A|B|C)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const teamId = r.text('teamId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const workcenterId = r.text('workcenterId', { max: 200 }) ?? ''
  const assetId = r.text('assetId', { max: 200 }) ?? ''
  const manufacturer = r.text('manufacturer', { max: 200 }) ?? ''
  const model = r.text('model', { max: 200 }) ?? ''
  const serialNo = r.text('serialNo', { max: 200 }) ?? ''
  const commissionedOn = r.text('commissionedOn', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const warrantyUntil = r.text('warrantyUntil', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    code,
    name,
    ...(typeId !== undefined ? { typeId } : {}),
    ...(parentId !== undefined ? { parentId } : {}),
    location,
    criticality: criticality as EquipmentCriticality,
    ...(teamId !== undefined ? { teamId } : {}),
    workcenterId,
    assetId,
    manufacturer,
    model,
    serialNo,
    ...(commissionedOn !== undefined ? { commissionedOn } : {}),
    ...(warrantyUntil !== undefined ? { warrantyUntil } : {}),
    notes,
  }
}

const columnsOf = (input: EquipmentInput) => ({
    code: input.code,
    name: input.name,
    type_id: input.typeId ?? null,
    parent_id: input.parentId ?? null,
    location: input.location ?? '',
    criticality: input.criticality,
    team_id: input.teamId ?? null,
    workcenter_id: input.workcenterId ?? '',
    asset_id: input.assetId ?? '',
    manufacturer: input.manufacturer ?? '',
    model: input.model ?? '',
    serial_no: input.serialNo ?? '',
    commissioned_on: input.commissionedOn ?? null,
    warranty_until: input.warrantyUntil ?? null,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends EquipmentInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError('Geçersiz girdi', [{ path: 'custom', message: 'alan kodu → değer nesnesi olmalı' }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<EquipmentRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError('Geçersiz girdi', [{ path: 'code', message: 'bu kod kullanılıyor' }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/equipment-refs.ts). */
export interface EquipmentRefs {
  typeId(id: string): Promise<unknown>
  parentId(id: string): Promise<unknown>
  teamId(id: string): Promise<unknown>
  workcenterId(id: string): Promise<unknown>
  assetId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: EquipmentRefs, input: EquipmentInput, before?: EquipmentRow) {
  const links = [
    { path: 'typeId', value: input.typeId, old: before?.type_id, find: refs.typeId },
    { path: 'parentId', value: input.parentId, old: before?.parent_id, find: refs.parentId },
    { path: 'teamId', value: input.teamId, old: before?.team_id, find: refs.teamId },
    { path: 'workcenterId', value: input.workcenterId, old: before?.workcenter_id, find: refs.workcenterId },
    { path: 'assetId', value: input.assetId, old: before?.asset_id, find: refs.assetId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: 'kayıt bulunamadı' })
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
}

/** Üst ekipman, kaydın kendi alt ekipmanlarından biri olamaz. */
async function assertNoCycle(table: ScopedTable<EquipmentRow>, id: string, parentId: string | undefined) {
  const parents = new Map((await table.find()).map((e) => [e.id, e.parent_id]))
  for (let at = parentId ?? null; at; at = parents.get(at) ?? null)
    if (at === id) throw new ValidationError('Geçersiz girdi', [{ path: 'parentId', message: 'alt ekipmanlarından biri üst ekipman olamaz' }])
}

/** Geçmişte görünen alan farkı */
export const equipmentChanges = (before: EquipmentRow, after: EquipmentRow) =>
  auditDiff({ ...toEquipment(before) }, { ...toEquipment(after) }, ['code', 'name', 'typeId', 'parentId', 'location', 'criticality', 'teamId', 'workcenterId', 'assetId', 'manufacturer', 'model', 'serialNo', 'commissionedOn', 'warrantyUntil', 'downReason', 'notes', 'status'])

const statusLabel = (id: string) => EquipmentMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: EquipmentRow) {
  if (!(EquipmentMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(`"${statusLabel(row.status)}" durumundaki kayıt değiştirilemez.`, [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: EquipmentRow) {
  if (row.status !== EquipmentMachine.initial)
    throw new ValidationError(`Yalnızca "${statusLabel(EquipmentMachine.initial)}" durumundaki kayıt silinebilir (şu an: ${statusLabel(row.status)}).`, [])
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof EquipmentMachine.transitions)[number]['id'], (r: InputReader) => Partial<EquipmentRow>>> = {
  'down': (r) => {
    const downReason = r.text('downReason', { required: true, max: 200 }) ?? ''
    return {
      down_reason: downReason,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<EquipmentRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  deps: MaintenanceDeps,
  command: CommandHandlerRegistration<StepInput, EquipmentDto>['command'],
  id: (typeof EquipmentMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, EquipmentDto> {
  const step = EquipmentMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `maintenance.equipment.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const asked = ASKED[id]?.(r)
      r.done()
      return { id: recordId, version, ...(asked ? { asked } : {}) }
    },
    async handle(input, ctx) {
      const before = await deps.t.equipmentList.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Ekipman bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      await assertManual(deps, before, id)
      const after = await changeStatus(deps, ctx, before, { to: step.to, version: input.version, ...(input.asked?.down_reason ? { reason: input.asked.down_reason } : {}) })
      ctx.audit.resource(RESOURCE, after.id, equipmentChanges(before, after))
      return toEquipment(after)
    },
  }
}

export function equipmentQueryHandlers(table: ScopedTable<EquipmentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, EquipmentDto[]> = {
    query: ListEquipmentList,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toEquipment)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<EquipmentDto>> = {
    query: PageEquipmentList,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(EquipmentMachine) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', typeId: 'type_id', parentId: 'parent_id', location: 'location' }
      )
      return { ...found, rows: found.rows.map(toEquipment) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, EquipmentDto> = {
    query: GetEquipment,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Ekipman bulunamadı.')
      return toEquipment(row)
    },
  }
  return [list, page, get]
}

export function equipmentCommandHandlers(deps: MaintenanceDeps, refs: EquipmentRefs) {
  const table = deps.t.equipmentList
  const create: CommandHandlerRegistration<EquipmentInput, EquipmentDto> = {
    command: CreateEquipment,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readEquipmentInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: EquipmentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        down_reason: '',
        status: EquipmentMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toEquipment(row)
    },
  }

  const update: CommandHandlerRegistration<EquipmentInput & { id: string; version: number }, EquipmentDto> = {
    command: UpdateEquipment,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readEquipmentInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Ekipman bulunamadı.')
      assertEditable(before)
      await assertUnique(table, input.code, before.id)
      if (input.parentId === before.id)
        throw new ValidationError('Geçersiz girdi', [{ path: 'parentId', message: 'kayıt kendisine bağlanamaz' }])
      if ((input.workcenterId ?? '') !== before.workcenter_id && before.status !== EquipmentMachine.initial)
        throw new ValidationError('Geçersiz girdi', [{ path: 'workcenterId', message: 'ekipman çalışır durumdayken değiştirilebilir' }])
      if ((input.parentId ?? null) !== before.parent_id) await assertNoCycle(table, before.id, input.parentId)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: EquipmentRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, equipmentChanges(before, after))
      return toEquipment(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteEquipment,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Ekipman bulunamadı.')
      assertDeletable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(deps, DownEquipment, 'down'), transition(deps, MaintainEquipment, 'maintain'), transition(deps, UpEquipment, 'up'), transition(deps, RetireEquipment, 'retire'), transition(deps, RestoreEquipment, 'restore')]
}
