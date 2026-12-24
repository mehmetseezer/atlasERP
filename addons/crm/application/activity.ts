/**
 * Aktiviteler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateActivity,
  DeleteActivity,
  GetActivity,
  ListActivities,
  UpdateActivity,
  CompleteActivity,
  ActivityMachine,
  type ActivityStatus,
  type ActivityKind,
  type ActivityDto,
  type ActivityInput,
} from '../contracts/index.ts'

export type ActivityRow = {
  id: string
  company_id: string
  kind: string
  subject: string
  due_on: string
  owner_id: string | null
  opportunity_id: string | null
  lead_id: string | null
  duration_min: number | null
  outcome: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'crm.activity.read' } as const
const CREATE = { permission: 'crm.activity.create' } as const
const UPDATE = { permission: 'crm.activity.update' } as const
const DELETE = { permission: 'crm.activity.delete' } as const
const RESOURCE = 'crm.activity'
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toActivity(r: ActivityRow): ActivityDto {
  return {
    id: r.id,
    kind: r.kind as ActivityKind,
    subject: r.subject,
    dueOn: r.due_on,
    ownerId: r.owner_id,
    opportunityId: r.opportunity_id,
    leadId: r.lead_id,
    durationMin: r.duration_min,
    outcome: r.outcome,
    status: r.status as ActivityStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readActivityInput(r: InputReader): ActivityInput {
  const kind = r.text('kind', { required: true, pattern: /^(call|meeting|email|task)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const dueOn = r.text('dueOn', { required: true, max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const ownerId = r.text('ownerId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const opportunityId = r.text('opportunityId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const leadId = r.text('leadId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const durationMin = r.int('durationMin', { min: 0 })
  const outcome = r.text('outcome', { max: 2000 }) ?? ''
  return {
    kind: kind as ActivityKind,
    subject,
    dueOn: dueOn as string,
    ...(ownerId !== undefined ? { ownerId } : {}),
    ...(opportunityId !== undefined ? { opportunityId } : {}),
    ...(leadId !== undefined ? { leadId } : {}),
    ...(durationMin !== undefined ? { durationMin } : {}),
    outcome,
  }
}

const columnsOf = (input: ActivityInput) => ({
    kind: input.kind,
    subject: input.subject,
    due_on: input.dueOn,
    owner_id: input.ownerId ?? null,
    opportunity_id: input.opportunityId ?? null,
    lead_id: input.leadId ?? null,
    duration_min: input.durationMin ?? null,
    outcome: input.outcome ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/activity-refs.ts). */
export interface ActivityRefs {
  ownerId(id: string): Promise<unknown>
  opportunityId(id: string): Promise<unknown>
  leadId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ActivityRefs, input: ActivityInput, before?: ActivityRow) {
  const links = [
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: refs.ownerId },
    { path: 'opportunityId', value: input.opportunityId, old: before?.opportunity_id, find: refs.opportunityId },
    { path: 'leadId', value: input.leadId, old: before?.lead_id, find: refs.leadId },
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

const statusLabel = (id: string) => ActivityMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: ActivityRow) {
  if (row.status !== ActivityMachine.initial)
    throw new ValidationError(
      `Yalnızca "${statusLabel(ActivityMachine.initial)}" durumundaki kayıt değiştirilebilir (şu an: ${statusLabel(row.status)}).`,
      []
    )
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof ActivityMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof ActivityRow, string]>>> = {
  'complete': [['outcome', 'Sonuç']],
}
/** Düğme için doldurulması gereken alanların adları */
export const missingActivityFields = (row: ActivityRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: ActivityRow, id: keyof typeof REQUIRED) {
  const missing = missingActivityFields(row, id)
  if (missing.length) throw new ValidationError(`Önce şu alanları doldurup kaydedin: ${missing.join(', ')}.`, [])
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<ActivityRow>,
  command: CommandHandlerRegistration<{ id: string; version: number }, ActivityDto>['command'],
  id: (typeof ActivityMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, ActivityDto> {
  const step = ActivityMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `crm.activity.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Aktivite bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      assertFilled(before, id)
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toActivity({ ...before, ...patch, version })
    },
  }
}

export function activityQueryHandlers(table: ScopedTable<ActivityRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ActivityDto[]> = {
    query: ListActivities,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['subject', 'asc']] })).map(toActivity)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ActivityDto> = {
    query: GetActivity,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Aktivite bulunamadı.')
      return toActivity(row)
    },
  }
  return [list, get]
}

export function activityCommandHandlers(table: ScopedTable<ActivityRow>, refs: ActivityRefs) {
  const create: CommandHandlerRegistration<ActivityInput, ActivityDto> = {
    command: CreateActivity,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readActivityInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: ActivityRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        status: ActivityMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toActivity(row)
    },
  }

  const update: CommandHandlerRegistration<ActivityInput & { id: string; version: number }, ActivityDto> = {
    command: UpdateActivity,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readActivityInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Aktivite bulunamadı.')
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toActivity({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteActivity,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Aktivite bulunamadı.')
      assertEditable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(table, CompleteActivity, 'complete')]
}
