/**
 * Aktiviteler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  matchesAny,
  openStates,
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
  CreateActivity,
  DeleteActivity,
  GetActivity,
  ListActivities,
  UpdateActivity,
  CompleteActivity,
  ActivityMachine,
  PageActivities,
  type ActivityStatus,
  type ActivityKind,
  type ActivityResult,
  type ActivityDto,
  type ActivityInput,
} from '../contracts/index.ts'
import { signalActivity } from './activity-signals.ts'
import type { LeadScorer } from './lead-scorer.ts'
import type { TeamDirectory } from './team-directory.ts'

export type ActivityRow = {
  id: string
  company_id: string
  kind: string
  subject: string
  due_on: string
  due_time: string
  owner_id: string | null
  opportunity_id: string | null
  lead_id: string | null
  duration_min: number | null
  outcome: string
  /** '' | reached | no_answer (application/contact-log.ts) */
  result: string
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
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function toActivity(r: ActivityRow): ActivityDto {
  return {
    id: r.id,
    kind: r.kind as ActivityKind,
    subject: r.subject,
    dueOn: r.due_on,
    dueTime: r.due_time,
    ownerId: r.owner_id,
    opportunityId: r.opportunity_id,
    leadId: r.lead_id,
    durationMin: r.duration_min,
    outcome: r.outcome,
    result: r.result as ActivityResult | '',
    status: r.status as ActivityStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readActivityInput(r: InputReader): ActivityInput {
  const kind = r.text('kind', { required: true, pattern: /^(call|meeting|email|task)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const dueOn = r.text('dueOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const dueTime = r.text('dueTime', { max: 5, pattern: TIME, patternMessage: __('SS:DD biçiminde saat') }) ?? ''
  const ownerId = r.text('ownerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const opportunityId = r.text('opportunityId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const leadId = r.text('leadId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const durationMin = r.int('durationMin', { min: 0 })
  const outcome = r.text('outcome', { max: 2000 }) ?? ''
  return {
    kind: kind as ActivityKind,
    subject,
    dueOn: dueOn as string,
    dueTime,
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
    due_time: input.dueTime ?? '',
    owner_id: input.ownerId ?? null,
    opportunity_id: input.opportunityId ?? null,
    lead_id: input.leadId ?? null,
    duration_min: input.durationMin ?? null,
    outcome: input.outcome ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends ActivityInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/activity-refs.ts). */
export interface ActivityRefs {
  ownerId(id: string): Promise<unknown>
  opportunityId(id: string): Promise<unknown>
  leadId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: ActivityRefs, input: ActivityInput, before?: ActivityRow, me?: string | null) {
  const links = [
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.ownerId(id)) },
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
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

const READ_ALL = 'crm.activity.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": crm.activity.read-all izni olmayan kullanıcı yalnızca kendisinin,
 * yönettiği satış ekibinin ve sahibi atanmamış kayıtları görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function activityScope(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: TeamDirectory): Promise<Array<TableFilter<ActivityRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [{ owner_id: null }, ...(me ? [{ owner_id: { in: [me, ...(await teams.ledBy(me))] } }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleActivity(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: TeamDirectory): Promise<(row: Pick<ActivityRow, 'owner_id'>) => boolean> {
  const scope = await activityScope(ctx, teams)
  return (row) => matchesAny<ActivityRow>(scope, row)
}

/** Tümünü görme izni olmayan kullanıcı kaydı yalnızca kendine ya da yönettiği ekibe verir; boş bırakırsa yeni kayıt kendisinin olur. */
async function assignOwner<T extends Pick<ActivityInput, 'ownerId'>>(ctx: HandlerContext, teams: TeamDirectory, input: T, before?: ActivityRow): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || input.ownerId === me || (await ctx.can(READ_ALL))) return input
  if (!input.ownerId) return before && !before.owner_id ? input : { ...input, ownerId: me }
  if ((await teams.ledBy(me)).includes(input.ownerId)) return input
  throw new ValidationError(__('Geçersiz girdi'), [{ path: 'ownerId', message: __('kaydı ekibiniz dışında birine vermek için tümünü görme izni gerekir') }])
}

const statusLabel = (id: string) => ActivityMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: ActivityRow) {
  if (row.status !== ActivityMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(ActivityMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof ActivityMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof ActivityRow, string]>>> = translated({
  'complete': [['outcome', 'Sonuç']],
})
/** Düğme için doldurulması gereken alanların adları */
export const missingActivityFields = (row: ActivityRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: ActivityRow, id: keyof typeof REQUIRED) {
  const missing = missingActivityFields(row, id)
  if (missing.length) throw new ValidationError(__('Önce şu alanları doldurup kaydedin: {missing}.', { missing: missing.join(', ') }), [])
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  teams: TeamDirectory,
  scorer: LeadScorer,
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
      if (!before || !(await visibleActivity(ctx, teams))(before)) throw new NotFoundError(__('Aktivite bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      assertFilled(before, id)
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ActivityRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id)
      await scorer.refreshById(ctx, [after.lead_id])
      await signalActivity(ctx, id, toActivity(after), toActivity(before))
      return toActivity(after)
    },
  }
}

export function activityQueryHandlers(teams: TeamDirectory, table: ScopedTable<ActivityRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ActivityDto[]> = {
    query: ListActivities,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['subject', 'asc']] })).filter(await visibleActivity(ctx, teams)).map(toActivity)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ActivityDto>> = {
    query: PageActivities,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await activityScope(ctx, teams)], views: { mine: [{ owner_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(ActivityMachine) } }] }, orderBy: [['subject', 'asc']] },
        grid,
        { subject: 'subject', ownerId: 'owner_id', opportunityId: 'opportunity_id', leadId: 'lead_id' }
      )
      return { ...found, rows: found.rows.map(toActivity) }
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
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleActivity(ctx, teams))(row)) throw new NotFoundError(__('Aktivite bulunamadı.'))
      return toActivity(row)
    },
  }
  return [list, page, get]
}

export function activityCommandHandlers(teams: TeamDirectory, table: ScopedTable<ActivityRow>, refs: ActivityRefs, scorer: LeadScorer) {
  const create: CommandHandlerRegistration<ActivityInput, ActivityDto> = {
    command: CreateActivity,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readActivityInput(r), input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = await assignOwner(ctx, teams, given)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: ActivityRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        result: '',
        status: ActivityMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalActivity(ctx, 'create', toActivity(row))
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
      const value = withCustom(readActivityInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleActivity(ctx, teams))(before)) throw new NotFoundError(__('Aktivite bulunamadı.'))
      assertEditable(before)
      const input = await assignOwner(ctx, teams, given, before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: ActivityRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id)
      await scorer.refreshById(ctx, [before.lead_id, after.lead_id])
      await signalActivity(ctx, 'update', toActivity(after), toActivity(before))
      return toActivity(after)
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
      if (!row || !(await visibleActivity(ctx, teams))(row)) throw new NotFoundError(__('Aktivite bulunamadı.'))
      assertEditable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      await scorer.refreshById(ctx, [row.lead_id])
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(teams, scorer, table, CompleteActivity, 'complete')]
}
