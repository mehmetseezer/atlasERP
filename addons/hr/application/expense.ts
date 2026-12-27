/**
 * Masraf talepleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreateExpense,
  DeleteExpense,
  GetExpense,
  ListExpenses,
  PageExpenses,
  UpdateExpense,
  SubmitExpense,
  ApproveExpense,
  RejectExpense,
  PayExpense,
  CancelExpense,
  ExpenseMachine,
  type ExpenseStatus,
  type ExpenseDto,
  type ExpenseDetailDto,
  type ExpenseDocumentInput,
  type ExpenseInput,
} from '../contracts/index.ts'
import { expenseTotals, expenseProblems } from '../domain/expense.ts'
import {
  assertExpenseLineRefs,
  findExpenseLines,
  readExpenseLines,
  saveExpenseLines,
  withExpenseTotals,
  type ExpenseLineRefs,
  type ExpenseLineRow,
} from './expense-line.ts'
import { signalExpense } from './expense-signals.ts'
import { announceExpense, assertExpenseLines, expenseStepValues } from './expense-rules.ts'
import { staffScope, type Viewer } from './people.ts'
import type { ExpenseRow, PeopleTables, StaffTables } from './rows.ts'

export type { ExpenseRow } from './rows.ts'

const READ = { permission: 'hr.expense.read' } as const
const CREATE = { permission: 'hr.expense.create' } as const
const UPDATE = { permission: 'hr.expense.update' } as const
const DELETE = { permission: 'hr.expense.delete' } as const
const RESOURCE = 'hr.expense'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ExpenseSequence = translated({
  code: RESOURCE,
  pattern: 'MSR-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Masraf talebi',
} as const)


export function toExpense(r: ExpenseRow): ExpenseDto {
  return {
    id: r.id,
    number: r.number,
    employeeId: r.employee_id,
    subject: r.subject,
    approverUserId: r.approver_user_id,
    rejectReason: r.reject_reason,
    paymentNo: r.payment_no,
    notes: r.notes,
    status: r.status as ExpenseStatus,
    approvalRequestId: r.approval_request_id,
    approvalNote: r.approval_note,
    taxAmountTotal: r.tax_amount_total ?? '0',
    amountTotal: r.amount_total ?? '0',
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readExpenseInput(r: InputReader): ExpenseInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    employeeId: employeeId as string,
    subject,
    notes,
  }
}

const columnsOf = (input: ExpenseInput) => ({
    employee_id: input.employeeId,
    subject: input.subject,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends ExpenseInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/expense-refs.ts). */
export interface ExpenseRefs {
  employeeId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ExpenseRefs, input: ExpenseInput, before?: ExpenseRow) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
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

const READ_ALL = 'hr.expense.read-all'

/**
 * Kayıt kuralı: hr.expense.read-all izni olmayan kullanıcı kendisinin ve ekibinin kayıtlarını ve onayına gelenleri görür; başkasının
 * kaydı yokmuş gibi davranılır (404).
 */
async function expenseScope(ctx: Viewer, people: PeopleTables): Promise<Array<TableFilter<ExpenseRow>>> {
  const team = await staffScope(ctx, people, READ_ALL)
  if (!team) return [{}]
  const me = ctx.principal?.userId
  return [{ employee_id: { in: team } }, ...(me ? [{ approver_user_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleExpense(ctx: Viewer, people: PeopleTables): Promise<(row: Pick<ExpenseRow, 'employee_id' | 'approver_user_id'>) => boolean> {
  const scope = await expenseScope(ctx, people)
  return (row) => matchesAny<ExpenseRow>(scope, row)
}

/** Kayıt yalnızca görülebilen personele açılır; başkası bulunamaz. */
async function assertStaff(ctx: Viewer, people: PeopleTables, input: Pick<ExpenseInput, 'employeeId'>) {
  if (!(await visibleExpense(ctx, people))({ employee_id: input.employeeId, approver_user_id: null }))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'employeeId', message: __('kayıt bulunamadı') }])
}

/** Geçmişte görünen alan farkı */
export const expenseChanges = (before: ExpenseRow, after: ExpenseRow) =>
  auditDiff({ ...toExpense(before) }, { ...toExpense(after) }, ['employeeId', 'subject', 'approverUserId', 'rejectReason', 'paymentNo', 'notes', 'status', 'taxAmountTotal', 'amountTotal'])

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<ExpenseLineRow>, row: ExpenseRow): Promise<ExpenseDetailDto> {
  const [filled = row] = await withExpenseTotals(lines, [row])
  return { ...toExpense(filled), lines: await findExpenseLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/expense.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof expenseProblems>[0]) {
  const problems = expenseProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

/** Belge toplamları; hesap kuralı domain/expense.ts içindedir. */
const totalColumns = (input: ExpenseDocumentInput) => {
  const totals = expenseTotals(input.lines)
  return { tax_amount_total: totals.taxAmountTotal, amount_total: totals.amountTotal }
}

const statusLabel = (id: string) => ExpenseMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: ExpenseRow) {
  if (!(ExpenseMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: ExpenseRow) {
  if (row.status !== ExpenseMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(ExpenseMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof ExpenseMachine.transitions)[number]['id'], (r: InputReader) => Partial<ExpenseRow>>> = {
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
  readonly asked?: Partial<ExpenseRow>
}

export type ExpenseTransitionId = (typeof ExpenseMachine.transitions)[number]['id']

/** Onaya giden düğmeler ve onay kuralındaki belge türü (Sistem yönetimi › Onay kuralları). */
export const ExpenseApprovals: Readonly<Partial<Record<ExpenseTransitionId, string>>> = {
  'approve': 'hr.expense-approve',
}

/** Düğmenin başka modüllerdeki işi; infrastructure/adapters/expense-actions.ts bağlar, aynı transaction'da çalışır. */
export interface ExpenseActions {
  /** Eşleşen onay kuralı varsa talebi açar ve kimliğini döner; yoksa undefined. */
  requestApproval(documentType: string, record: ExpenseDetailDto): Promise<string | undefined>
  cancelApproval(requestId: string, record: ExpenseDetailDto): Promise<void>
  /** Ödemeyi finans yapıyorsa elle "Ödendi" denmez. */
  financePays(): boolean
}

export interface ExpenseStepDeps {
  readonly people: StaffTables
  readonly table: ScopedTable<ExpenseRow>
  readonly lines: ScopedTable<ExpenseLineRow>
  readonly actions: ExpenseActions
}

/** Durum geçişinin kendisi: düğme ve olay tüketicisi aynı adımı çalıştırır. Kaynak durumu çağıran denetler. */
export async function applyExpenseStep(
  s: ExpenseStepDeps,
  ctx: HandlerContext,
  before: ExpenseRow,
  id: ExpenseTransitionId,
  options: { readonly version?: number; readonly values?: Partial<ExpenseRow>; readonly approved?: boolean } = {}
): Promise<ExpenseRow> {
  const step = ExpenseMachine.transitions.find((t) => t.id === id)!
  const rule = options.approved ? {} : await expenseStepValues(s.people, ctx, before, id, s.actions.financePays())
  // Düğmenin sorduğu bilgiler geçişten önce yazılmış sayılır.
  const values = { ...rule, ...options.values }
  const current = { ...before, ...values }
  if (step.requireLines) assertComplete(await findExpenseLines(s.lines, before.id))
  const save = async (state: Partial<ExpenseRow>): Promise<ExpenseRow> => {
    const patch = { ...values, ...state, updated_at: ctx.now().toISOString() }
    const version = await s.table.updateVersioned({ id: before.id }, options.version ?? before.version, patch)
    return { ...before, ...patch, version }
  }
  const record = await detail(s.lines, current)
  const documentType = ExpenseApprovals[id]
  if (!options.approved) {
    if (documentType) {
      const requestId = await s.actions.requestApproval(documentType, record)
      if (requestId) return save({ status: 'pending_approval', approval_request_id: requestId, approval_note: '' })
    } else if (before.approval_request_id) await s.actions.cancelApproval(before.approval_request_id, record)
  }
  const after = await save({ status: step.to, approval_request_id: null, approval_note: '' })
  await signalExpense(ctx, id, toExpense(after), toExpense(before))
  await announceExpense(s.people, ctx, id, after, before)
  return after
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  people: StaffTables,
  table: ScopedTable<ExpenseRow>,
  lines: ScopedTable<ExpenseLineRow>,
  actions: ExpenseActions,
  command: CommandHandlerRegistration<StepInput, ExpenseDetailDto>['command'],
  id: (typeof ExpenseMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, ExpenseDetailDto> {
  const step = ExpenseMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `hr.expense.${id}` },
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
      if (!before || !(await visibleExpense(ctx, people))(before)) throw new NotFoundError(__('Masraf talebi bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const after = await applyExpenseStep({ people, table, lines, actions }, ctx, before, id, { version: input.version, ...(input.asked ? { values: input.asked } : {}) })
      ctx.audit.resource(RESOURCE, before.id, expenseChanges(before, after))
      return detail(lines, after)
    },
  }
}

export function expenseQueryHandlers(people: PeopleTables, table: ScopedTable<ExpenseRow>, lines: ScopedTable<ExpenseLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ExpenseDto[]> = {
    query: ListExpenses,
    access: READ,
    async handle(_input, ctx) {
      return (await withExpenseTotals(lines, (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleExpense(ctx, people)))).map(toExpense)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ExpenseDto>> = {
    query: PageExpenses,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await expenseScope(ctx, people)], views: { mine: [{ approver_user_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(ExpenseMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', employeeId: 'employee_id', subject: 'subject', approverUserId: 'approver_user_id', rejectReason: 'reject_reason', paymentNo: 'payment_no' }
      )
      return { ...found, rows: (await withExpenseTotals(lines, found.rows)).map(toExpense) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ExpenseDetailDto> = {
    query: GetExpense,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleExpense(ctx, people))(row)) throw new NotFoundError(__('Masraf talebi bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function expenseCommandHandlers(people: StaffTables, table: ScopedTable<ExpenseRow>, lines: ScopedTable<ExpenseLineRow>, refs: ExpenseRefs, lineRefs: ExpenseLineRefs, actions: ExpenseActions) {
  const create: CommandHandlerRegistration<ExpenseDocumentInput, ExpenseDetailDto> = {
    command: CreateExpense,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom({ ...readExpenseInput(r), lines: readExpenseLines(input, r) }, input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertStaff(ctx, people, input)
      await assertExpenseLineRefs(lineRefs, input.lines)
      await assertExpenseLines(people, ctx, input.lines)
      const now = ctx.now().toISOString()
      const row: ExpenseRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ExpenseSequence.code),
        ...columnsOf(input),
        approver_user_id: null,
        reject_reason: '',
        payment_no: '',
        status: ExpenseMachine.initial,
        approval_request_id: null,
        approval_note: '',
        ...totalColumns(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveExpenseLines(lines, ctx, row.id, input.lines)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalExpense(ctx, 'create', toExpense(row))
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<ExpenseDocumentInput & { id: string; version: number }, ExpenseDetailDto> = {
    command: UpdateExpense,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom({ ...readExpenseInput(r), lines: readExpenseLines(input, r) }, input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleExpense(ctx, people))(before)) throw new NotFoundError(__('Masraf talebi bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      await assertStaff(ctx, people, input)
      await assertExpenseLineRefs(lineRefs, input.lines, await lines.find({ expense_id: before.id }))
      await assertExpenseLines(people, ctx, input.lines)
      const patch = { ...columnsOf(input), ...totalColumns(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveExpenseLines(lines, ctx, before.id, input.lines)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: ExpenseRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, expenseChanges(before, after))
      await signalExpense(ctx, 'update', toExpense(after), toExpense(before))
      return detail(lines, after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteExpense,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleExpense(ctx, people))(row)) throw new NotFoundError(__('Masraf talebi bulunamadı.'))
      assertDeletable(row)
      try {
        await lines.delete({ expense_id: row.id })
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

  return [create, update, remove, transition(people, table, lines, actions, SubmitExpense, 'submit'), transition(people, table, lines, actions, ApproveExpense, 'approve'), transition(people, table, lines, actions, RejectExpense, 'reject'), transition(people, table, lines, actions, PayExpense, 'pay'), transition(people, table, lines, actions, CancelExpense, 'cancel')]
}
