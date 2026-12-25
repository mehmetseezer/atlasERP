/**
 * Zaman ve malzeme faturası (Modül Kitapçığı project, kural 2 ve 3; kabul 1). Taslağı finance açar; kayıtlar aynı
 * işlemde faturalandı olur. Fatura iptal edilir ya da taslağı silinirse kayıtlar onaylı durumuna döner.
 */
import { AuthorizationError, DomainError, NotFoundError, ValidationError } from '@atlas/kernel'
import { defineCommand, ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { CanInvoiceTime, InvoiceTimesheets, ListBillableTime, type BillableTimeDto } from '../contracts/index.ts'
import { amountOf, timeLines } from '../domain/billing.ts'
import { hours, hoursText, isDate } from '../domain/time.ts'
import { visibleProject, visibleTimesheet } from './access.ts'
import { billRateOf, isBillable } from './budget.ts'
import type { ProjectAppTables, ProjectRow } from './rows.ts'
import { toTimesheet } from './timesheet.ts'
import { assertStep, writeStep } from './timesheet-steps.ts'
import { pickTimesheets, readIds } from './timesheet-week.ts'

export interface InvoiceLine {
  readonly timesheetId: string
  readonly description: string
  readonly hours: string
  readonly rate: string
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
  return [list, can]
}

export function billingCommandHandlers(t: ProjectAppTables, invoicing: Invoicing) {
  const invoice: CommandHandlerRegistration<{ projectId: string; ids: readonly string[]; invoiceDate?: string }, { invoiceId: string; count: number }> = {
    command: InvoiceTimesheets,
    access: INVOICE,
    validate(input) {
      const r = new InputReader(input)
      const projectId = r.text('projectId', { required: true, pattern: ID }) ?? ''
      const ids = readIds(r)
      const invoiceDate = r.text('invoiceDate', { max: 10 }) || undefined
      if (invoiceDate && !isDate(invoiceDate)) r.issues.push({ path: 'invoiceDate', message: 'YYYY-AA-GG biçiminde tarih' })
      r.done()
      return { projectId, ids, ...(invoiceDate ? { invoiceDate } : {}) }
    },
    async handle(input, ctx) {
      if (!invoicing.available()) throw new DomainError('Fatura açmak için Finans modülü kurulu ve etkin olmalı.')
      const project = await t.projects.findOne({ id: input.projectId })
      if (!project || !(await visibleProject(ctx, t))(project)) throw new NotFoundError('Proje bulunamadı.')
      if (project.billing_type !== 'time_material') throw new ValidationError('Zaman kayıtları yalnızca "Zaman ve malzeme" projesinde faturalanır.', [])
      if (!project.partner_id) throw new ValidationError('Projenin müşterisi seçilmemiş.', [])
      const rows = await pickTimesheets(t, ctx, input.ids)
      const members = await t.members.find({ project_id: project.id })
      const entries = rows.map((row) => {
        assertStep(row, 'invoice')
        if (row.project_id !== project.id) throw new ValidationError('Seçilen kayıtların hepsi aynı projede olmalı.', [])
        if (!row.billable) throw new ValidationError(`${dmy(row.work_date)} tarihli kayıt faturalanabilir değil.`, [])
        const rate = billRateOf(project, members, row.user_id)
        if (rate === null) throw new ValidationError('Saat ücreti eksik: projeye ya da "Ekip ve ücretler" ekranında kişiye fatura saat ücreti girin.', [])
        return { id: row.id, userId: row.user_id, taskId: row.task_id, workDate: row.work_date, hours: row.hours, rate }
      })
      const names = await invoicing.names()
      const tasks = new Map((await t.tasks.find({ project_id: project.id })).map((x) => [x.id, x.name]))
      const lines = timeLines(entries, project.currency_code).map((l) => {
        const period = l.from === l.to ? dmy(l.from) : `${dmy(l.from)} - ${dmy(l.to)}`
        const tail = [names.get(l.userId), period].filter(Boolean).join(', ')
        return { timesheetId: l.id, description: `${(tasks.get(l.taskId ?? '') ?? project.name).slice(0, 120)} (${tail})`.slice(0, 200), hours: hoursText(l.hours), rate: l.rate }
      })
      const invoiceId = await invoicing.openDraft({
        project,
        partnerId: project.partner_id,
        currencyCode: project.currency_code,
        ...(input.invoiceDate ? { invoiceDate: input.invoiceDate } : {}),
        // Sürüm her geçişte artar: iptalden sonra aynı kayıtlar yeni bir taslak açar.
        idempotencyKey: `project.time:${rows[0]!.id}:${rows[0]!.version}`,
        lines,
      })
      const rates = new Map(entries.map((e) => [e.id, e.rate]))
      for (const row of rows) await writeStep(t, ctx, row, row.version, { status: 'invoiced', invoice_id: invoiceId, bill_rate: rates.get(row.id)! })
      return { invoiceId, count: rows.length }
    },
  }
  const release: CommandHandlerRegistration<{ invoiceId: string }, { count: number }> = {
    command: ReleaseInvoicedTimesheets,
    access: INVOICE,
    async handle(input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError('Bu işlem yalnızca fatura olaylarına açıktır.')
      const rows = await t.timesheets.find({ invoice_id: input.invoiceId, status: 'invoiced' })
      for (const row of rows) await writeStep(t, ctx, row, row.version, { status: 'approved', invoice_id: '', bill_rate: null })
      return { count: rows.length }
    },
  }
  return [invoice, release]
}
