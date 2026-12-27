/**
 * Zimmetler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  matchesAny,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreateAssetIssue,
  DeleteAssetIssue,
  GetAssetIssue,
  ListAssetIssues,
  PageAssetIssues,
  UpdateAssetIssue,
  IssueAssetIssue,
  ReturnAssetIssue,
  LoseAssetIssue,
  AssetIssueMachine,
  type AssetIssueStatus,
  type AssetIssueCategory,
  type AssetIssueDto,
  type AssetIssueInput,
} from '../contracts/index.ts'
import { assertAssetIssue, assertAssetStep } from './staff-record-rules.ts'
import { staffScope, type Viewer } from './people.ts'
import type { AssetIssueRow, PeopleTables } from './rows.ts'

export type { AssetIssueRow } from './rows.ts'

const READ = { permission: 'hr.asset-issue.read' } as const
const CREATE = { permission: 'hr.asset-issue.create' } as const
const UPDATE = { permission: 'hr.asset-issue.update' } as const
const DELETE = { permission: 'hr.asset-issue.delete' } as const
const RESOURCE = 'hr.asset-issue'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const AssetIssueSequence = translated({
  code: RESOURCE,
  pattern: 'ZMT-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Zimmet',
} as const)
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toAssetIssue(r: AssetIssueRow): AssetIssueDto {
  return {
    id: r.id,
    number: r.number,
    employeeId: r.employee_id,
    item: r.item,
    category: r.category as AssetIssueCategory,
    assetRef: r.asset_ref,
    serialNo: r.serial_no,
    issuedOn: r.issued_on,
    dueOn: r.due_on,
    issueCondition: r.issue_condition,
    issuedByUserId: r.issued_by_user_id,
    returnedOn: r.returned_on,
    returnCondition: r.return_condition,
    notes: r.notes,
    status: r.status as AssetIssueStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readAssetIssueInput(r: InputReader): AssetIssueInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const item = r.text('item', { required: true, max: 200 }) ?? ''
  const category = r.text('category', { required: true, pattern: /^(computer|phone|vehicle|tool|clothing|card|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const assetRef = r.text('assetRef', { max: 200 }) ?? ''
  const serialNo = r.text('serialNo', { max: 200 }) ?? ''
  const issuedOn = r.text('issuedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const dueOn = r.text('dueOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const issueCondition = r.text('issueCondition', { max: 200 }) ?? ''
  const issuedByUserId = r.text('issuedByUserId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    employeeId: employeeId as string,
    item,
    category: category as AssetIssueCategory,
    assetRef,
    serialNo,
    issuedOn: issuedOn as string,
    ...(dueOn !== undefined ? { dueOn } : {}),
    issueCondition,
    ...(issuedByUserId !== undefined ? { issuedByUserId } : {}),
    notes,
  }
}

const columnsOf = (input: AssetIssueInput) => ({
    employee_id: input.employeeId,
    item: input.item,
    category: input.category,
    asset_ref: input.assetRef ?? '',
    serial_no: input.serialNo ?? '',
    issued_on: input.issuedOn,
    due_on: input.dueOn ?? null,
    issue_condition: input.issueCondition ?? '',
    issued_by_user_id: input.issuedByUserId ?? null,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends AssetIssueInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/asset-issue-refs.ts). */
export interface AssetIssueRefs {
  employeeId(id: string): Promise<unknown>
  issuedByUserId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: AssetIssueRefs, input: AssetIssueInput, before?: AssetIssueRow, me?: string | null) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
    { path: 'issuedByUserId', value: input.issuedByUserId, old: before?.issued_by_user_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.issuedByUserId(id)) },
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

const READ_ALL = 'hr.asset-issue.read-all'

/**
 * Kayıt kuralı: hr.asset-issue.read-all izni olmayan kullanıcı kendisinin ve ekibinin kayıtlarını görür; başkasının
 * kaydı yokmuş gibi davranılır (404).
 */
async function assetIssueScope(ctx: Viewer, people: PeopleTables): Promise<Array<TableFilter<AssetIssueRow>>> {
  const team = await staffScope(ctx, people, READ_ALL)
  if (!team) return [{}]
  return [{ employee_id: { in: team } }]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleAssetIssue(ctx: Viewer, people: PeopleTables): Promise<(row: Pick<AssetIssueRow, 'employee_id'>) => boolean> {
  const scope = await assetIssueScope(ctx, people)
  return (row) => matchesAny<AssetIssueRow>(scope, row)
}


/** Kayıt yalnızca görülebilen personele açılır; başkası bulunamaz. */
async function assertStaff(ctx: Viewer, people: PeopleTables, input: Pick<AssetIssueInput, 'employeeId'>) {
  if (!(await visibleAssetIssue(ctx, people))({ employee_id: input.employeeId }))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'employeeId', message: __('kayıt bulunamadı') }])
}

/** Geçmişte görünen alan farkı */
export const assetIssueChanges = (before: AssetIssueRow, after: AssetIssueRow) =>
  auditDiff({ ...toAssetIssue(before) }, { ...toAssetIssue(after) }, ['employeeId', 'item', 'category', 'assetRef', 'serialNo', 'issuedOn', 'dueOn', 'issueCondition', 'issuedByUserId', 'returnedOn', 'returnCondition', 'notes', 'status'])

const statusLabel = (id: string) => AssetIssueMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: AssetIssueRow) {
  if (row.status !== AssetIssueMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(AssetIssueMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof AssetIssueMachine.transitions)[number]['id'], (r: InputReader) => Partial<AssetIssueRow>>> = {
  'return': (r) => {
    const returnedOn = r.text('returnedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
    const returnCondition = r.text('returnCondition', { max: 200 }) ?? ''
    return {
      returned_on: returnedOn as string,
      ...(r.has('returnCondition') ? { return_condition: returnCondition } : {}),
    }
  },
  'lose': (r) => {
    const returnedOn = r.text('returnedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
    const returnCondition = r.text('returnCondition', { required: true, max: 200 }) ?? ''
    return {
      returned_on: returnedOn as string,
      return_condition: returnCondition,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<AssetIssueRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  people: PeopleTables,
  table: ScopedTable<AssetIssueRow>,
  command: CommandHandlerRegistration<StepInput, AssetIssueDto>['command'],
  id: (typeof AssetIssueMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, AssetIssueDto> {
  const step = AssetIssueMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `hr.asset-issue.${id}` },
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
      if (!before || !(await visibleAssetIssue(ctx, people))(before)) throw new NotFoundError(__('Zimmet bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      await assertAssetStep(people, ctx, { ...before, ...input.asked }, id)
      const patch = { ...input.asked, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: AssetIssueRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, assetIssueChanges(before, after))
      return toAssetIssue(after)
    },
  }
}

export function assetIssueQueryHandlers(people: PeopleTables, table: ScopedTable<AssetIssueRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, AssetIssueDto[]> = {
    query: ListAssetIssues,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['issued_on', 'desc']] })).filter(await visibleAssetIssue(ctx, people)).map(toAssetIssue)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<AssetIssueDto>> = {
    query: PageAssetIssues,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await assetIssueScope(ctx, people)], views: { mine: [{ issued_by_user_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(AssetIssueMachine) } }] }, orderBy: [['issued_on', 'desc']] },
        grid,
        { number: 'number', employeeId: 'employee_id', item: 'item', serialNo: 'serial_no' }
      )
      return { ...found, rows: found.rows.map(toAssetIssue) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AssetIssueDto> = {
    query: GetAssetIssue,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleAssetIssue(ctx, people))(row)) throw new NotFoundError(__('Zimmet bulunamadı.'))
      return toAssetIssue(row)
    },
  }
  return [list, page, get]
}

export function assetIssueCommandHandlers(people: PeopleTables, table: ScopedTable<AssetIssueRow>, refs: AssetIssueRefs) {
  const create: CommandHandlerRegistration<AssetIssueInput, AssetIssueDto> = {
    command: CreateAssetIssue,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readAssetIssueInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      await assertStaff(ctx, people, input)
      await assertAssetIssue(people, input)
      const now = ctx.now().toISOString()
      const row: AssetIssueRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(AssetIssueSequence.code),
        ...columnsOf(input),
        returned_on: null,
        return_condition: '',
        status: AssetIssueMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toAssetIssue(row)
    },
  }

  const update: CommandHandlerRegistration<AssetIssueInput & { id: string; version: number }, AssetIssueDto> = {
    command: UpdateAssetIssue,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readAssetIssueInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleAssetIssue(ctx, people))(before)) throw new NotFoundError(__('Zimmet bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      await assertStaff(ctx, people, input)
      await assertAssetIssue(people, input)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: AssetIssueRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, assetIssueChanges(before, after))
      return toAssetIssue(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteAssetIssue,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleAssetIssue(ctx, people))(row)) throw new NotFoundError(__('Zimmet bulunamadı.'))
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
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(people, table, IssueAssetIssue, 'issue'), transition(people, table, ReturnAssetIssue, 'return'), transition(people, table, LoseAssetIssue, 'lose')]
}
