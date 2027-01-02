/**
 * Bordro dönemleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreatePeriod,
  DeletePeriod,
  GetPeriod,
  ListPeriods,
  PagePeriods,
  UpdatePeriod,
  CalculatePeriod,
  ReopenPeriod,
  ApprovePeriod,
  PostPeriod,
  ReversePeriod,
  PeriodMachine,
  type PeriodStatus,
  type PeriodDto,
  type PeriodInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type PeriodRow = {
  id: string
  company_id: string
  number: string
  month: string
  payment_date: string | null
  employee_count: number | null
  gross_total: string | null
  net_total: string | null
  cost_total: string | null
  posted_on: string | null
  slips_sent_at: string | null
  reverse_reason: string
  notes: string
  status: string
  approval_request_id: string | null
  approval_note: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.period.read' } as const
const CREATE = { permission: 'payroll.period.create' } as const
const UPDATE = { permission: 'payroll.period.update' } as const
const DELETE = { permission: 'payroll.period.delete' } as const
const RESOURCE = 'payroll.period'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const PeriodSequence = translated({
  code: RESOURCE,
  pattern: 'BD-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Bordro dönemi',
} as const)
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toPeriod(r: PeriodRow): PeriodDto {
  return {
    id: r.id,
    number: r.number,
    month: r.month,
    paymentDate: r.payment_date,
    employeeCount: r.employee_count,
    grossTotal: r.gross_total,
    netTotal: r.net_total,
    costTotal: r.cost_total,
    postedOn: r.posted_on,
    reverseReason: r.reverse_reason,
    notes: r.notes,
    status: r.status as PeriodStatus,
    approvalRequestId: r.approval_request_id,
    approvalNote: r.approval_note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readPeriodInput(r: InputReader): PeriodInput {
  const month = r.text('month', { required: true, max: 200 }) ?? ''
  const paymentDate = r.text('paymentDate', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    month,
    ...(paymentDate !== undefined ? { paymentDate } : {}),
    notes,
  }
}

const columnsOf = (input: PeriodInput) => ({
    month: input.month,
    payment_date: input.paymentDate ?? null,
    notes: input.notes ?? '',
})

/** Geçmişte görünen alan farkı */
export const periodChanges = (before: PeriodRow, after: PeriodRow) =>
  auditDiff({ ...toPeriod(before) }, { ...toPeriod(after) }, ['month', 'paymentDate', 'employeeCount', 'grossTotal', 'netTotal', 'costTotal', 'postedOn', 'reverseReason', 'notes', 'status'])

const statusLabel = (id: string) => PeriodMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: PeriodRow) {
  if (row.status !== PeriodMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(PeriodMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof PeriodMachine.transitions)[number]['id'], (r: InputReader) => Partial<PeriodRow>>> = {
  'reverse': (r) => {
    const reverseReason = r.text('reverseReason', { required: true, max: 200 }) ?? ''
    return {
      reverse_reason: reverseReason,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<PeriodRow>
}

export type PeriodTransitionId = (typeof PeriodMachine.transitions)[number]['id']

/** Onaya giden düğmeler ve onay kuralındaki belge türü (Sistem yönetimi › Onay kuralları). */
export const PeriodApprovals: Readonly<Partial<Record<PeriodTransitionId, string>>> = {
  'approve': 'payroll.period-approve',
}

/** Düğmenin başka modüllerdeki işi; infrastructure/adapters/period-actions.ts bağlar, aynı transaction'da çalışır. */
export interface PeriodActions {
  /** Eşleşen onay kuralı varsa talebi açar ve kimliğini döner; yoksa undefined. */
  requestApproval(documentType: string, record: PeriodDto): Promise<string | undefined>
  cancelApproval(requestId: string, record: PeriodDto): Promise<void>
}

/** Geçişin bordro tarafındaki işi (payroll-run.ts): hesap, kesinleştirme, geri alma. Kayda yazılacak kolonları döner. */
export interface PeriodSteps {
  run(id: PeriodTransitionId, row: PeriodRow, ctx: HandlerContext): Promise<Partial<PeriodRow>>
  /** Yeni dönemin puantajını doldurur. */
  opened(row: PeriodRow, ctx: HandlerContext): Promise<void>
}

export interface PeriodStepDeps {
  readonly steps: PeriodSteps
  readonly table: ScopedTable<PeriodRow>
  readonly actions: PeriodActions
}

/** Durum geçişinin kendisi: düğme ve olay tüketicisi aynı adımı çalıştırır. Kaynak durumu çağıran denetler. */
export async function applyPeriodStep(
  s: PeriodStepDeps,
  ctx: HandlerContext,
  before: PeriodRow,
  id: PeriodTransitionId,
  options: { readonly version?: number; readonly values?: Partial<PeriodRow>; readonly approved?: boolean } = {}
): Promise<PeriodRow> {
  const step = PeriodMachine.transitions.find((t) => t.id === id)!
  // Düğmenin sorduğu bilgiler geçişten önce yazılmış sayılır.
  const current = { ...before, ...options.values }
  const save = async (values: Partial<PeriodRow>): Promise<PeriodRow> => {
    const patch = { ...options.values, ...values, updated_at: ctx.now().toISOString() }
    const version = await s.table.updateVersioned({ id: before.id }, options.version ?? before.version, patch)
    return { ...before, ...patch, version }
  }
  const record = toPeriod(current)
  const documentType = PeriodApprovals[id]
  if (!options.approved) {
    if (documentType) {
      const requestId = await s.actions.requestApproval(documentType, record)
      if (requestId) return save({ status: 'pending_approval', approval_request_id: requestId, approval_note: '' })
    } else if (before.approval_request_id) await s.actions.cancelApproval(before.approval_request_id, record)
  }
  const written = await s.steps.run(id, current, ctx)
  return save({ ...written, status: step.to, approval_request_id: null, approval_note: '' })
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<PeriodRow>,
  actions: PeriodActions,
  steps: PeriodSteps,
  command: CommandHandlerRegistration<StepInput, PeriodDto>['command'],
  id: (typeof PeriodMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, PeriodDto> {
  const step = PeriodMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `payroll.period.${id}` },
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
      if (!before) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const after = await applyPeriodStep({ table, actions, steps }, ctx, before, id, { version: input.version, ...(input.asked ? { values: input.asked } : {}) })
      ctx.audit.resource(RESOURCE, before.id, periodChanges(before, after))
      return toPeriod(after)
    },
  }
}

export function periodQueryHandlers(table: ScopedTable<PeriodRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, PeriodDto[]> = {
    query: ListPeriods,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toPeriod)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<PeriodDto>> = {
    query: PagePeriods,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(PeriodMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', month: 'month' }
      )
      return { ...found, rows: found.rows.map(toPeriod) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PeriodDto> = {
    query: GetPeriod,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
      return toPeriod(row)
    },
  }
  return [list, page, get]
}

export function periodCommandHandlers(table: ScopedTable<PeriodRow>, actions: PeriodActions, rules: RecordRules<PeriodInput, PeriodRow>, steps: PeriodSteps) {
  const create: CommandHandlerRegistration<PeriodInput, PeriodDto> = {
    command: CreatePeriod,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readPeriodInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: PeriodRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(PeriodSequence.code),
        ...columnsOf(input),
        employee_count: null,
        gross_total: null,
        net_total: null,
        cost_total: null,
        posted_on: null,
        slips_sent_at: null,
        reverse_reason: '',
        ...derived,
        status: PeriodMachine.initial,
        approval_request_id: null,
        approval_note: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await steps.opened(row, ctx)
      ctx.audit.resource(RESOURCE, row.id)
      return toPeriod(row)
    },
  }

  const update: CommandHandlerRegistration<PeriodInput & { id: string; version: number }, PeriodDto> = {
    command: UpdatePeriod,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readPeriodInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
      assertEditable(before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: PeriodRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, periodChanges(before, after))
      return toPeriod(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePeriod,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
      assertEditable(row)
      await rules.remove?.(row)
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

  return [create, update, remove, transition(table, actions, steps, CalculatePeriod, 'calculate'), transition(table, actions, steps, ReopenPeriod, 'reopen'), transition(table, actions, steps, ApprovePeriod, 'approve'), transition(table, actions, steps, PostPeriod, 'post'), transition(table, actions, steps, ReversePeriod, 'reverse')]
}
