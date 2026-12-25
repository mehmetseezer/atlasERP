/**
 * Arıza bildirimleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  auditDiff,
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
  CreateRequest,
  DeleteRequest,
  GetRequest,
  ListRequests,
  PageRequests,
  UpdateRequest,
  AcceptRequest,
  RejectRequest,
  RequestMachine,
  type RequestStatus,
  type RequestPriority,
  type RequestDto,
  type RequestInput,
} from '../contracts/index.ts'

export type RequestRow = {
  id: string
  company_id: string
  number: string
  equipment_id: string
  description: string
  equipment_stopped: number
  priority: string
  failure_code_id: string | null
  reported_by_id: string
  work_order_id: string | null
  reject_reason: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'maintenance.request.read' } as const
const CREATE = { permission: 'maintenance.request.create' } as const
const UPDATE = { permission: 'maintenance.request.update' } as const
const DELETE = { permission: 'maintenance.request.delete' } as const
const RESOURCE = 'maintenance.request'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const RequestSequence = {
  code: RESOURCE,
  pattern: 'ARZ-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Arıza bildirimi',
} as const


export function toRequest(r: RequestRow): RequestDto {
  return {
    id: r.id,
    number: r.number,
    equipmentId: r.equipment_id,
    description: r.description,
    equipmentStopped: r.equipment_stopped === 1,
    priority: r.priority as RequestPriority,
    failureCodeId: r.failure_code_id,
    reportedById: r.reported_by_id,
    workOrderId: r.work_order_id,
    rejectReason: r.reject_reason,
    status: r.status as RequestStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readRequestInput(r: InputReader): RequestInput {
  const equipmentId = r.text('equipmentId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const description = r.text('description', { required: true, max: 2000 }) ?? ''
  const equipmentStopped = r.bool('equipmentStopped') ?? false
  const priority = r.text('priority', { required: true, pattern: /^(low|normal|high|urgent)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const failureCodeId = r.text('failureCodeId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const reportedById = r.text('reportedById', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  return {
    equipmentId: equipmentId as string,
    description,
    equipmentStopped,
    priority: priority as RequestPriority,
    ...(failureCodeId !== undefined ? { failureCodeId } : {}),
    reportedById: reportedById as string,
  }
}

const columnsOf = (input: RequestInput) => ({
    equipment_id: input.equipmentId,
    description: input.description,
    equipment_stopped: input.equipmentStopped ? 1 : 0,
    priority: input.priority,
    failure_code_id: input.failureCodeId ?? null,
    reported_by_id: input.reportedById,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/request-refs.ts). */
export interface RequestRefs {
  equipmentId(id: string): Promise<unknown>
  failureCodeId(id: string): Promise<unknown>
  reportedById(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: RequestRefs, input: RequestInput, before?: RequestRow, me?: string | null) {
  const links = [
    { path: 'equipmentId', value: input.equipmentId, old: before?.equipment_id, find: refs.equipmentId },
    { path: 'failureCodeId', value: input.failureCodeId, old: before?.failure_code_id, find: refs.failureCodeId },
    { path: 'reportedById', value: input.reportedById, old: before?.reported_by_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.reportedById(id)) },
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

const READ_ALL = 'maintenance.request.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": maintenance.request.read-all izni olmayan kullanıcı yalnızca kendisinin ve
 * sahibi atanmamış kayıtları görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function requestScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<RequestRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [...(me ? [{ reported_by_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleRequest(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<RequestRow, 'reported_by_id'>) => boolean> {
  const scope = await requestScope(ctx)
  return (row) => matchesAny<RequestRow>(scope, row)
}

/** Tümünü görme izni olmayan kullanıcı kaydı yalnızca kendine alır; boş bırakırsa yeni kayıt kendisinin olur. */
async function assignOwner<T extends Pick<RequestInput, 'reportedById'>>(ctx: HandlerContext, input: T, before?: RequestRow): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || input.reportedById === me || (await ctx.can(READ_ALL))) return input
  if (!input.reportedById) return before && !before.reported_by_id ? input : { ...input, reportedById: me }
  throw new ValidationError('Geçersiz girdi', [{ path: 'reportedById', message: 'kaydı başkasına vermek için tümünü görme izni gerekir' }])
}

/** Geçmişte görünen alan farkı */
export const requestChanges = (before: RequestRow, after: RequestRow) =>
  auditDiff({ ...toRequest(before) }, { ...toRequest(after) }, ['equipmentId', 'description', 'equipmentStopped', 'priority', 'failureCodeId', 'reportedById', 'workOrderId', 'rejectReason', 'status'])

const statusLabel = (id: string) => RequestMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: RequestRow) {
  if (row.status !== RequestMachine.initial)
    throw new ValidationError(
      `Yalnızca "${statusLabel(RequestMachine.initial)}" durumundaki kayıt değiştirilebilir (şu an: ${statusLabel(row.status)}).`,
      []
    )
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof RequestMachine.transitions)[number]['id'], (r: InputReader) => Partial<RequestRow>>> = {
  'reject': (r) => {
    const rejectReason = r.text('rejectReason', { required: true, max: 200 }) ?? ''
    return {
      reject_reason: rejectReason,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<RequestRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<RequestRow>,
  command: CommandHandlerRegistration<StepInput, RequestDto>['command'],
  id: (typeof RequestMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, RequestDto> {
  const step = RequestMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `maintenance.request.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const asked = ASKED[id]?.(r)
      r.done()
      return { id: recordId, version, ...(asked ? { asked } : {}) }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleRequest(ctx))(before)) throw new NotFoundError('Arıza bildirimi bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      const current = { ...before, ...input.asked }
      const patch = { ...input.asked, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: RequestRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, requestChanges(before, after))
      return toRequest(after)
    },
  }
}

export function requestQueryHandlers(table: ScopedTable<RequestRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, RequestDto[]> = {
    query: ListRequests,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleRequest(ctx)).map(toRequest)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<RequestDto>> = {
    query: PageRequests,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await requestScope(ctx)], views: { mine: [{ reported_by_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(RequestMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', equipmentId: 'equipment_id', failureCodeId: 'failure_code_id', reportedById: 'reported_by_id' }
      )
      return { ...found, rows: found.rows.map(toRequest) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, RequestDto> = {
    query: GetRequest,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleRequest(ctx))(row)) throw new NotFoundError('Arıza bildirimi bulunamadı.')
      return toRequest(row)
    },
  }
  return [list, page, get]
}

export function requestCommandHandlers(table: ScopedTable<RequestRow>, refs: RequestRefs) {
  const create: CommandHandlerRegistration<RequestInput, RequestDto> = {
    command: CreateRequest,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readRequestInput(r)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = await assignOwner(ctx, given)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: RequestRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(RequestSequence.code),
        ...columnsOf(input),
        work_order_id: null,
        reject_reason: '',
        status: RequestMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toRequest(row)
    },
  }

  const update: CommandHandlerRegistration<RequestInput & { id: string; version: number }, RequestDto> = {
    command: UpdateRequest,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readRequestInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleRequest(ctx))(before)) throw new NotFoundError('Arıza bildirimi bulunamadı.')
      assertEditable(before)
      const input = await assignOwner(ctx, given, before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: RequestRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, requestChanges(before, after))
      return toRequest(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteRequest,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleRequest(ctx))(row)) throw new NotFoundError('Arıza bildirimi bulunamadı.')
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

  return [create, update, remove, transition(table, AcceptRequest, 'accept'), transition(table, RejectRequest, 'reject')]
}
