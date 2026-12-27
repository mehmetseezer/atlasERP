/**
 * Proje masrafları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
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
} from '@atlas/sdk'
import {
  CreateExpense,
  DeleteExpense,
  GetExpense,
  ListExpenses,
  PageExpenses,
  UpdateExpense,
  ApproveExpense,
  ReopenExpense,
  InvoiceExpense,
  ExpenseMachine,
  type ExpenseStatus,
  type ExpenseDto,
  type ExpenseInput,
} from '../contracts/index.ts'
import { billedExpense, invoiceItem, type Invoicing } from './billing.ts'
import { watchBudgets } from './budget.ts'
import { openProject } from './item-rules.ts'
import { isDate } from '../domain/time.ts'
import { projectItemScope, visibleItem } from './access.ts'
import type { ProjectAppTables, ExpenseRow } from './rows.ts'

export type { ExpenseRow } from './rows.ts'

const READ = { permission: 'project.expense.read' } as const
const CREATE = { permission: 'project.expense.create' } as const
const UPDATE = { permission: 'project.expense.update' } as const
const DELETE = { permission: 'project.expense.delete' } as const
const RESOURCE = 'project.expense'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toExpense(r: ExpenseRow): ExpenseDto {
  return {
    id: r.id,
    projectId: r.project_id,
    spentOn: r.spent_on,
    description: r.description,
    documentNo: r.document_no,
    amount: r.amount,
    billable: r.billable === 1,
    markup: r.markup,
    invoiceId: r.invoice_id,
    notes: r.notes,
    status: r.status as ExpenseStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readExpenseInput(r: InputReader): ExpenseInput {
  const projectId = r.text('projectId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const spentOn = r.text('spentOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const description = r.text('description', { required: true, max: 200 }) ?? ''
  const documentNo = r.text('documentNo', { max: 200 }) ?? ''
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  const billable = r.bool('billable') ?? false
  const markup = r.text('markup', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('markup', markup, { min: '0', max: '1000' })
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    projectId: projectId as string,
    spentOn: spentOn as string,
    description,
    documentNo,
    amount: amount as string,
    billable,
    ...(markup !== undefined ? { markup } : {}),
    notes,
  }
}

const columnsOf = (input: ExpenseInput) => ({
    project_id: input.projectId,
    spent_on: input.spentOn,
    description: input.description,
    document_no: input.documentNo ?? '',
    amount: input.amount,
    billable: input.billable ? 1 : 0,
    markup: input.markup ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/expense-refs.ts). */
export interface ExpenseRefs {
  projectId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ExpenseRefs, input: ExpenseInput, before?: ExpenseRow) {
  const links = [
    { path: 'projectId', value: input.projectId, old: before?.project_id, find: refs.projectId },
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

/** Geçmişte görünen alan farkı */
export const expenseChanges = (before: ExpenseRow, after: ExpenseRow) =>
  auditDiff({ ...toExpense(before) }, { ...toExpense(after) }, ['projectId', 'spentOn', 'description', 'documentNo', 'amount', 'billable', 'markup', 'invoiceId', 'notes', 'status'])

const statusLabel = (id: string) => ExpenseMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: ExpenseRow) {
  if (row.status !== ExpenseMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(ExpenseMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

async function invoiceExpense(t: ProjectAppTables, ctx: HandlerContext, invoicing: Invoicing, row: ExpenseRow): Promise<string> {
  if (row.billable !== 1) throw new ValidationError(__('Bu masraf müşteriye yansıtılmıyor.'), [])
  const project = (await t.projects.findOne({ id: row.project_id }))!
  const amount = billedExpense(row, project.currency_code)
  return invoiceItem(t, ctx, invoicing, { type: RESOURCE, id: row.id, version: row.version, projectId: row.project_id, description: row.description, amount })
}

/** Masraf açık projeye yazılır; iç projenin müşterisi yoktur. */
async function assertRules(t: ProjectAppTables, ctx: HandlerContext, input: ExpenseInput): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  const project = await openProject(t, ctx, input.projectId, issues)
  if (!isDate(input.spentOn)) issues.push({ path: 'spentOn', message: __('geçerli bir tarih değil') })
  if (Number(input.amount) === 0) issues.push({ path: 'amount', message: __('sıfırdan büyük olmalı') })
  if (input.billable && project?.billing_type === 'internal') issues.push({ path: 'billable', message: __('iç projenin masrafı müşteriye yansıtılmaz') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: ProjectAppTables,
  invoicing: Invoicing,
  command: CommandHandlerRegistration<{ id: string; version: number }, ExpenseDto>['command'],
  id: (typeof ExpenseMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, ExpenseDto> {
  const step = ExpenseMachine.transitions.find((x) => x.id === id)!
  const table = t.expenses
  return {
    command: command,
    access: { permission: `project.expense.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleItem(ctx, t))(before)) throw new NotFoundError(__('Proje masrafı bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const announceBudget = id === 'approve' ? await watchBudgets(t, ctx, [before.project_id]) : undefined
      const patch = { status: step.to, ...(id === 'invoice' ? { invoice_id: await invoiceExpense(t, ctx, invoicing, before) } : {}), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ExpenseRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, expenseChanges(before, after))
      await announceBudget?.()
      return toExpense(after)
    },
  }
}

export function expenseQueryHandlers(t: ProjectAppTables) {
  const table = t.expenses
  const list: QueryHandlerRegistration<Record<string, never>, ExpenseDto[]> = {
    query: ListExpenses,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['spent_on', 'desc']] })).filter(await visibleItem(ctx, t)).map(toExpense)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ExpenseDto>> = {
    query: PageExpenses,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await projectItemScope<ExpenseRow>(ctx, t)], views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(ExpenseMachine) } }] }, orderBy: [['spent_on', 'desc']] },
        grid,
        { projectId: 'project_id', description: 'description', documentNo: 'document_no' }
      )
      return { ...found, rows: found.rows.map(toExpense) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ExpenseDto> = {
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
      if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Proje masrafı bulunamadı.'))
      return toExpense(row)
    },
  }
  return [list, page, get]
}

export function expenseCommandHandlers(t: ProjectAppTables, refs: ExpenseRefs, invoicing: Invoicing) {
  const table = t.expenses
  const create: CommandHandlerRegistration<ExpenseInput, ExpenseDto> = {
    command: CreateExpense,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readExpenseInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertRules(t, ctx, input)
      const now = ctx.now().toISOString()
      const row: ExpenseRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        invoice_id: '',
        status: ExpenseMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toExpense(row)
    },
  }

  const update: CommandHandlerRegistration<ExpenseInput & { id: string; version: number }, ExpenseDto> = {
    command: UpdateExpense,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readExpenseInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleItem(ctx, t))(before)) throw new NotFoundError(__('Proje masrafı bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      await assertRules(t, ctx, input)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ExpenseRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, expenseChanges(before, after))
      return toExpense(after)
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
      if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Proje masrafı bulunamadı.'))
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

  return [create, update, remove, transition(t, invoicing, ApproveExpense, 'approve'), transition(t, invoicing, ReopenExpense, 'reopen'), transition(t, invoicing, InvoiceExpense, 'invoice')]
}
