/**
 * Zaman ve malzeme faturası (Modül Kitapçığı project, kural 2 ve 3; kabul 1). Taslağı finance açar; kayıtlar aynı
 * işlemde faturalandı olur. Fatura iptal edilir ya da taslağı silinirse kayıtlar onaylı durumuna döner.
 */
import { AuthorizationError, DomainError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { auditDiff, defineCommand, ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { CanInvoiceTime, InvoiceTimesheets, ListBillableExpenses, ListBillableTime, type BillableExpenseDto, type BillableTimeDto, type ProjectBillingType } from '../contracts/index.ts'
import { amountOf, timeLines } from '../domain/billing.ts'
import { withMarkup } from '../domain/progress.ts'
import { hours, hoursText, isDate } from '../domain/time.ts'
import { visibleItem, visibleProject, visibleTimesheet } from './access.ts'
import { billRateOf, isBillable } from './budget.ts'
import type { ExpenseRow, MilestoneRow, ProgressBillRow, ProjectAppTables, ProjectRow } from './rows.ts'
import { toTimesheet } from './timesheet.ts'
import { assertStep, writeStep } from './timesheet-steps.ts'
import { MAX_IDS, pickTimesheets } from './timesheet-week.ts'

export interface InvoiceLine {
  /** Kaynak kaydın kimliği (zaman kaydı, masraf, kilometre taşı ya da hakediş) */
  readonly id: string
  readonly description: string
  readonly qty: string
  readonly unit: 'hour' | 'piece'
  readonly price: string
}
export interface InvoiceRequest {
  readonly project: Pick<ProjectRow, 'id' | 'code' | 'name' | 'tax_id'>
  readonly partnerId: string
  readonly currencyCode: string
  readonly invoiceDate?: string
  readonly idempotencyKey: string
  readonly lines: readonly InvoiceLine[]
}
/** finance isteğe bağlıdır; infrastructure/adapters/finance.ts bağlar. */
export interface Invoicing {
  available(): boolean
  openDraft(request: InvoiceRequest): Promise<string>
  /** Kullanıcı adları; kullanıcıları görme izni yoksa boş */
  names(): Promise<ReadonlyMap<string, string>>
}

/** Fatura iptal edildi ya da taslağı silindi; yalnızca olay tüketicisi çağırır. */
export const ReleaseInvoicedTimesheets = defineCommand<{ readonly invoiceId: string }, { readonly count: number }>('project.release-invoiced-timesheets.v1')

const INVOICE = { permission: 'project.timesheet.invoice' } as const
const dmy = (iso: string) => iso.split('-').reverse().join('.')

/** Fatura açılabilecek proje: finance hazır, proje görülebilir, müşterisi belli. */
async function billableProject(t: ProjectAppTables, ctx: HandlerContext, invoicing: Invoicing, projectId: string): Promise<ProjectRow & { partner_id: string }> {
  if (!invoicing.available()) throw new DomainError(__('Fatura açmak için Finans modülü kurulu ve etkin olmalı.'))
  const project = await t.projects.findOne({ id: projectId })
  if (!project || !(await visibleProject(ctx, t))(project)) throw new NotFoundError(__('Proje bulunamadı.'))
  if (!project.partner_id) throw new ValidationError(__('Projenin müşterisi seçilmemiş.'), [])
  return { ...project, partner_id: project.partner_id }
}

export interface InvoiceItem {
  readonly type: 'project.milestone' | 'project.progress-bill' | 'project.expense'
  readonly id: string
  readonly version: number
  readonly projectId: string
  readonly description: string
  /** Proje para biriminde, vergi hariç */
  readonly amount: string | null
}
const BILLING_OF: Readonly<Record<InvoiceItem['type'], readonly ProjectBillingType[]>> = {
  'project.milestone': ['fixed'],
  'project.progress-bill': ['progress'],
  'project.expense': ['time_material', 'fixed', 'progress'],
}

/** Kilometre taşı, hakediş ya da masraf için tek satırlı fatura taslağı; faturanın kimliğini döner. */
export async function invoiceItem(t: ProjectAppTables, ctx: HandlerContext, invoicing: Invoicing, item: InvoiceItem): Promise<string> {
  const project = await billableProject(t, ctx, invoicing, item.projectId)
  if (!(BILLING_OF[item.type] as readonly string[]).includes(project.billing_type)) throw new ValidationError(__('Bu kayıt projenin sözleşme türünde faturalanmaz.'), [])
  // Siparişten açılan projenin bedeli satış siparişinden faturalanır; masraf siparişte yoktur.
  if (project.sales_order_ref && item.type !== 'project.expense') throw new ValidationError(__('Bu projenin bedeli satış siparişinden faturalanır.'), [])
  if (!item.amount || Number(item.amount) <= 0) throw new ValidationError(__('Faturalanacak tutar girilmemiş.'), [])
  return invoicing.openDraft({
    project,
    partnerId: project.partner_id,
    currencyCode: project.currency_code,
    // Sürüm her geçişte artar: iptalden sonra aynı kayıt yeni bir taslak açar.
    idempotencyKey: `${item.type}:${item.id}:${item.version}`,
    lines: [{ id: item.id, description: item.description.slice(0, 200), qty: '1', unit: 'piece', price: item.amount }],
  })
}

/** Müşteriye yansıtılacak masraf tutarı (kâr yüzdesi dahil). */
export const billedExpense = (row: ExpenseRow, currency: string): string => withMarkup(row.amount, row.markup, currency).toDecimalString()

export function billingQueryHandlers(t: ProjectAppTables, invoicing: Invoicing) {
  const list: QueryHandlerRegistration<{ projectId?: string }, BillableTimeDto[]> = {
    query: ListBillableTime,
    access: INVOICE,
    validate(input) {
      const r = new InputReader(input)
      const projectId = r.text('projectId', { pattern: ID })
      r.done()
      return projectId ? { projectId } : {}
    },
    async handle(input, ctx) {
      const projects = new Map((await t.projects.find(input.projectId ? { id: input.projectId } : {})).filter(await visibleProject(ctx, t)).map((p) => [p.id, p]))
      const members = await t.members.find({})
      const rows = await t.timesheets.find({ status: 'approved', ...(input.projectId ? { project_id: input.projectId } : {}) }, { orderBy: [['work_date', 'asc'], ['created_at', 'asc']] })
      return rows.filter(await visibleTimesheet(ctx, t)).flatMap((r) => {
        const project = projects.get(r.project_id)
        if (!project || !isBillable(project, r)) return []
        const rate = billRateOf(project, members, r.user_id)
        return [{ ...toTimesheet(r), rate, amount: rate === null ? null : amountOf(hours(r.hours), rate, project.currency_code).toDecimalString(), currencyCode: project.currency_code }]
      })
    },
  }
  const can: QueryHandlerRegistration<Record<string, never>, boolean> = { query: CanInvoiceTime, access: INVOICE, handle: () => invoicing.available() }
  const expenses: QueryHandlerRegistration<{ projectId?: string }, BillableExpenseDto[]> = {
    query: ListBillableExpenses,
    access: INVOICE,
    validate: list.validate!,
    async handle(input, ctx) {
      const projects = new Map((await t.projects.find(input.projectId ? { id: input.projectId } : {})).filter(await visibleProject(ctx, t)).map((p) => [p.id, p]))
      const rows = await t.expenses.find({ status: 'approved', billable: 1, ...(input.projectId ? { project_id: input.projectId } : {}) }, { orderBy: [['spent_on', 'asc'], ['created_at', 'asc']] })
      return rows.flatMap((r) => {
        const project = projects.get(r.project_id)
        if (!project) return []
        return [{ id: r.id, projectId: r.project_id, spentOn: r.spent_on, description: r.description, documentNo: r.document_no, amount: billedExpense(r, project.currency_code), currencyCode: project.currency_code }]
      })
    },
  }
  return [list, expenses, can]
}

type Billed = MilestoneRow | ProgressBillRow | ExpenseRow
/** Fatura durumunu sürüm kontrolüyle yazar ve denetim kaydına işler. */
async function writeItem<T extends Billed>(table: Pick<ScopedTable<T>, 'updateVersioned'>, ctx: HandlerContext, type: InvoiceItem['type'], row: T, values: { status: string; invoice_id: string }): Promise<void> {
  await table.updateVersioned({ id: row.id } as Partial<T>, row.version, { ...values, updated_at: ctx.now().toISOString() } as unknown as Partial<T>)
  ctx.audit.resource(type, row.id, auditDiff({ status: row.status, invoiceId: row.invoice_id }, { status: values.status, invoiceId: values.invoice_id }, ['status', 'invoiceId']))
}

/** Seçilen masraflar kilitlenir; onaylı, müşteriye yansıtılacak ve aynı projede olmalı. */
async function pickExpenses(t: ProjectAppTables, ctx: HandlerContext, project: ProjectRow, ids: readonly string[]): Promise<ExpenseRow[]> {
  const visible = await visibleItem(ctx, t)
  const rows: ExpenseRow[] = []
  for (const id of ids) {
    const row = await t.expenses.lockForUpdate({ id })
    if (!row || !visible(row)) throw new NotFoundError(__('Proje masrafı bulunamadı.'))
    if (row.project_id !== project.id) throw new ValidationError(__('Seçilen kayıtların hepsi aynı projede olmalı.'), [])
    if (row.status !== 'approved' || row.billable !== 1) throw new ValidationError(__('"{description}" masrafı faturalanabilir değil.', { description: row.description }), [])
    rows.push(row)
  }
  return rows
}

export function billingCommandHandlers(t: ProjectAppTables, invoicing: Invoicing) {
  const invoice: CommandHandlerRegistration<{ projectId: string; ids?: readonly string[]; expenseIds?: readonly string[]; invoiceDate?: string }, { invoiceId: string; count: number }> = {
    command: InvoiceTimesheets,
    access: INVOICE,
    validate(input) {
      const r = new InputReader(input)
      const projectId = r.text('projectId', { required: true, pattern: ID }) ?? ''
      const ids = r.list('ids', { pattern: ID, max: MAX_IDS })
      const expenseIds = r.list('expenseIds', { pattern: ID, max: MAX_IDS })
      if (!ids.length && !expenseIds.length) r.issues.push({ path: 'ids', message: __('en az bir kayıt seçin') })
      const invoiceDate = r.text('invoiceDate', { max: 10 }) || undefined
      if (invoiceDate && !isDate(invoiceDate)) r.issues.push({ path: 'invoiceDate', message: __('YYYY-AA-GG biçiminde tarih') })
      r.done()
      return { projectId, ids, expenseIds, ...(invoiceDate ? { invoiceDate } : {}) }
    },
    async handle(input, ctx) {
      const project = await billableProject(t, ctx, invoicing, input.projectId)
      const rows = await pickTimesheets(t, ctx, input.ids ?? [])
      if (rows.length && project.billing_type !== 'time_material') throw new ValidationError(__('Zaman kayıtları yalnızca "Zaman ve malzeme" projesinde faturalanır.'), [])
      const expenses = await pickExpenses(t, ctx, project, input.expenseIds ?? [])
      const members = await t.members.find({ project_id: project.id })
      const entries = rows.map((row) => {
        assertStep(row, 'invoice')
        if (row.project_id !== project.id) throw new ValidationError(__('Seçilen kayıtların hepsi aynı projede olmalı.'), [])
        if (!row.billable) throw new ValidationError(__('{work_date} tarihli kayıt faturalanabilir değil.', { work_date: dmy(row.work_date) }), [])
        const rate = billRateOf(project, members, row.user_id)
        if (rate === null) throw new ValidationError(__('Saat ücreti eksik: projeye ya da "Ekip ve ücretler" ekranında kişiye fatura saat ücreti girin.'), [])
        return { id: row.id, userId: row.user_id, taskId: row.task_id, workDate: row.work_date, hours: row.hours, rate }
      })
      const names = await invoicing.names()
      const tasks = new Map((await t.tasks.find({ project_id: project.id })).map((x) => [x.id, x.name]))
      const lines = timeLines(entries, project.currency_code).map((l) => {
        const period = l.from === l.to ? dmy(l.from) : `${dmy(l.from)} - ${dmy(l.to)}`
        const tail = [names.get(l.userId), period].filter(Boolean).join(', ')
        return { id: l.id, unit: 'hour' as const, description: `${(tasks.get(l.taskId ?? '') ?? project.name).slice(0, 120)} (${tail})`.slice(0, 200), qty: hoursText(l.hours), price: l.rate }
      })
      const costs = expenses.map((e) => ({
        id: e.id,
        unit: 'piece' as const,
        description: `${e.description} (${[e.document_no, dmy(e.spent_on)].filter(Boolean).join(', ')})`.slice(0, 200),
        qty: '1',
        price: billedExpense(e, project.currency_code),
      }))
      const first = rows[0] ?? expenses[0]!
      const invoiceId = await invoicing.openDraft({
        project,
        partnerId: project.partner_id,
        currencyCode: project.currency_code,
        ...(input.invoiceDate ? { invoiceDate: input.invoiceDate } : {}),
        // Sürüm her geçişte artar: iptalden sonra aynı kayıtlar yeni bir taslak açar.
        idempotencyKey: `project.time:${first.id}:${first.version}`,
        lines: [...lines, ...costs],
      })
      const rates = new Map(entries.map((e) => [e.id, e.rate]))
      for (const row of rows) await writeStep(t, ctx, row, row.version, { status: 'invoiced', invoice_id: invoiceId, bill_rate: rates.get(row.id)! })
      for (const row of expenses) await writeItem(t.expenses, ctx, 'project.expense', row, { status: 'invoiced', invoice_id: invoiceId })
      return { invoiceId, count: rows.length + expenses.length }
    },
  }
  const release: CommandHandlerRegistration<{ invoiceId: string }, { count: number }> = {
    command: ReleaseInvoicedTimesheets,
    access: INVOICE,
    async handle(input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca fatura olaylarına açıktır.'))
      const rows = await t.timesheets.find({ invoice_id: input.invoiceId, status: 'invoiced' })
      for (const row of rows) await writeStep(t, ctx, row, row.version, { status: 'approved', invoice_id: '', bill_rate: null })
      const where = { invoice_id: input.invoiceId, status: 'invoiced' }
      const milestones = await t.milestones.find(where)
      for (const row of milestones) await writeItem(t.milestones, ctx, 'project.milestone', row, { status: 'reached', invoice_id: '' })
      const bills = await t.progressBills.find(where)
      for (const row of bills) await writeItem(t.progressBills, ctx, 'project.progress-bill', row, { status: 'approved', invoice_id: '' })
      const expenses = await t.expenses.find(where)
      for (const row of expenses) await writeItem(t.expenses, ctx, 'project.expense', row, { status: 'approved', invoice_id: '' })
      return { count: rows.length + milestones.length + bills.length + expenses.length }
    },
  }
  return [invoice, release]
}
