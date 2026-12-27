/**
 * DÖF aksiyonları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  localDate,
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
  CreateCapaAction,
  DeleteCapaAction,
  GetCapaAction,
  ListCapaActions,
  PageCapaActions,
  UpdateCapaAction,
  CompleteCapaAction,
  ReopenCapaAction,
  CapaActionMachine,
  type CapaActionStatus,
  type CapaActionDto,
  type CapaActionInput,
} from '../contracts/index.ts'
import { signalCapaAction } from './capa-action-signals.ts'
import { assertCapaTakesActions } from './capa-flow.ts'
import type { QualityDeps } from './deps.ts'
import type { CapaActionRow } from './rows.ts'

const READ = { permission: 'quality.capa-action.read' } as const
const CREATE = { permission: 'quality.capa-action.create' } as const
const UPDATE = { permission: 'quality.capa-action.update' } as const
const DELETE = { permission: 'quality.capa-action.delete' } as const
const RESOURCE = 'quality.capa-action'
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toCapaAction(r: CapaActionRow): CapaActionDto {
  return {
    id: r.id,
    subject: r.subject,
    capaId: r.capa_id,
    ownerId: r.owner_id,
    dueOn: r.due_on,
    notes: r.notes,
    doneOn: r.done_on,
    evidence: r.evidence,
    status: r.status as CapaActionStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCapaActionInput(r: InputReader): CapaActionInput {
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const capaId = r.text('capaId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const ownerId = r.text('ownerId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const dueOn = r.text('dueOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    subject,
    capaId: capaId as string,
    ownerId: ownerId as string,
    dueOn: dueOn as string,
    notes,
  }
}

const columnsOf = (input: CapaActionInput) => ({
    subject: input.subject,
    capa_id: input.capaId,
    owner_id: input.ownerId,
    due_on: input.dueOn,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/capa-action-refs.ts). */
export interface CapaActionRefs {
  capaId(id: string): Promise<unknown>
  ownerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: CapaActionRefs, input: CapaActionInput, before?: CapaActionRow, me?: string | null) {
  const links = [
    { path: 'capaId', value: input.capaId, old: before?.capa_id, find: refs.capaId },
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.ownerId(id)) },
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

const READ_ALL = 'quality.capa-action.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": quality.capa-action.read-all izni olmayan kullanıcı yalnızca kendisinin ve
 * sahibi atanmamış kayıtları görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function capaActionScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<CapaActionRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [...(me ? [{ owner_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleCapaAction(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<CapaActionRow, 'owner_id'>) => boolean> {
  const scope = await capaActionScope(ctx)
  return (row) => matchesAny<CapaActionRow>(scope, row)
}

/** Tümünü görme izni olmayan kullanıcı kaydı yalnızca kendine alır; boş bırakırsa yeni kayıt kendisinin olur. */
async function assignOwner<T extends Pick<CapaActionInput, 'ownerId'>>(ctx: HandlerContext, input: T, before?: CapaActionRow): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || input.ownerId === me || (await ctx.can(READ_ALL))) return input
  if (!input.ownerId) return before && !before.owner_id ? input : { ...input, ownerId: me }
  throw new ValidationError(__('Geçersiz girdi'), [{ path: 'ownerId', message: __('kaydı başkasına vermek için tümünü görme izni gerekir') }])
}

/** Geçmişte görünen alan farkı */
export const capaActionChanges = (before: CapaActionRow, after: CapaActionRow) =>
  auditDiff({ ...toCapaAction(before) }, { ...toCapaAction(after) }, ['subject', 'capaId', 'ownerId', 'dueOn', 'notes', 'doneOn', 'evidence', 'status'])

const statusLabel = (id: string) => CapaActionMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: CapaActionRow) {
  if (row.status !== CapaActionMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(CapaActionMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof CapaActionMachine.transitions)[number]['id'], (r: InputReader) => Partial<CapaActionRow>>> = {
  'complete': (r) => {
    const evidence = r.text('evidence', { required: true, max: 2000 }) ?? ''
    return {
      evidence: evidence,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<CapaActionRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  deps: QualityDeps,
  command: CommandHandlerRegistration<StepInput, CapaActionDto>['command'],
  id: (typeof CapaActionMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, CapaActionDto> {
  const table = deps.t.capaActions
  const step = CapaActionMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `quality.capa-action.${id}` },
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
      if (!before || !(await visibleCapaAction(ctx))(before)) throw new NotFoundError(__('DÖF aksiyonu bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      if (id === 'reopen') await assertCapaTakesActions(deps, before.capa_id)
      const patch = { ...input.asked, done_on: id === 'complete' ? localDate(ctx.now()) : null, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: CapaActionRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, capaActionChanges(before, after))
      await signalCapaAction(ctx, id, toCapaAction(after), toCapaAction(before))
      return toCapaAction(after)
    },
  }
}

export function capaActionQueryHandlers(table: ScopedTable<CapaActionRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CapaActionDto[]> = {
    query: ListCapaActions,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['subject', 'asc']] })).filter(await visibleCapaAction(ctx)).map(toCapaAction)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<CapaActionDto>> = {
    query: PageCapaActions,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await capaActionScope(ctx)], views: { mine: [{ owner_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(CapaActionMachine) } }] }, orderBy: [['subject', 'asc']] },
        grid,
        { subject: 'subject', capaId: 'capa_id', ownerId: 'owner_id' }
      )
      return { ...found, rows: found.rows.map(toCapaAction) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CapaActionDto> = {
    query: GetCapaAction,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleCapaAction(ctx))(row)) throw new NotFoundError(__('DÖF aksiyonu bulunamadı.'))
      return toCapaAction(row)
    },
  }
  return [list, page, get]
}

export function capaActionCommandHandlers(deps: QualityDeps, refs: CapaActionRefs) {
  const table = deps.t.capaActions
  const create: CommandHandlerRegistration<CapaActionInput, CapaActionDto> = {
    command: CreateCapaAction,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readCapaActionInput(r)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = await assignOwner(ctx, given)
      await assertCapaTakesActions(deps, input.capaId)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: CapaActionRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        done_on: null,
        evidence: '',
        status: CapaActionMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      await signalCapaAction(ctx, 'create', toCapaAction(row))
      return toCapaAction(row)
    },
  }

  const update: CommandHandlerRegistration<CapaActionInput & { id: string; version: number }, CapaActionDto> = {
    command: UpdateCapaAction,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readCapaActionInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleCapaAction(ctx))(before)) throw new NotFoundError(__('DÖF aksiyonu bulunamadı.'))
      assertEditable(before)
      const input = await assignOwner(ctx, given, before)
      await assertCapaTakesActions(deps, input.capaId)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: CapaActionRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, capaActionChanges(before, after))
      await signalCapaAction(ctx, 'update', toCapaAction(after), toCapaAction(before))
      return toCapaAction(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCapaAction,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleCapaAction(ctx))(row)) throw new NotFoundError(__('DÖF aksiyonu bulunamadı.'))
      assertEditable(row)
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

  return [create, update, remove, transition(deps, CompleteCapaAction, 'complete'), transition(deps, ReopenCapaAction, 'reopen')]
}
