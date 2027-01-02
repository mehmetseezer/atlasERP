/** Toplu izin (ADR-0083): bayram köprüsü ya da idari izin. Yönetici kararıdır; talep ve onay adımı olmadan onaylı açılır. */
import { ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { CreateBulkLeave, PreviewBulkLeave, type BulkLeaveInput, type BulkLeaveRowDto } from '../contracts/index.ts'
import { LeaveRequestSequence } from './leave-request.ts'
import { announceLeave } from './leave-request-signals.ts'
import { assertRequestable, planLeave } from './leave.ts'
import { employeeScope, type Viewer } from './people.ts'
import type { EmployeeRow, LeaveRequestRow, LeaveTables } from './rows.ts'

const BULK = { permission: 'hr.leave-request.bulk' } as const
const DATE = { max: 10, pattern: /^\d{4}-\d{2}-\d{2}$/ } as const
const MAX_PEOPLE = 2000

function readInput(r: InputReader): BulkLeaveInput {
  const patternMessage = __('YYYY-AA-GG biçiminde tarih')
  return {
    typeId: r.text('typeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? '',
    startDate: r.text('startDate', { required: true, ...DATE, patternMessage }) ?? '',
    endDate: r.text('endDate', { required: true, ...DATE, patternMessage }) ?? '',
    halfDay: r.bool('halfDay') ?? false,
    reason: r.text('reason', { max: 2000 }) ?? '',
  }
}

/** Kişiye özgü hatayı satıra çevirir: tarih ve tür hatası hepsinde aynı olduğu için yine de görünür. */
const problemOf = (error: unknown): string => {
  if (error instanceof ValidationError) return error.issues[0]?.message ?? error.message
  throw error
}

export function bulkLeaveHandlers(t: LeaveTables) {
  const people = async (ctx: Viewer): Promise<EmployeeRow[]> => {
    const scope = await employeeScope(ctx, t)
    return t.employees.select({ where: { stage: 'active' }, anyOf: [scope], orderBy: [['name', 'asc']] })
  }
  async function plan(input: BulkLeaveInput, employee: EmployeeRow): Promise<{ draft: Pick<LeaveRequestRow, 'employee_id' | 'type_id' | 'start_date' | 'end_date' | 'half_day' | 'days'>; problem: string }> {
    const draft = { employee_id: employee.id, type_id: input.typeId, start_date: input.startDate, end_date: input.endDate, half_day: input.halfDay ? 1 : 0, days: null as string | null }
    try {
      draft.days = await planLeave(t, draft)
      await assertRequestable(t, { ...draft, id: '' } as LeaveRequestRow)
      return { draft, problem: '' }
    } catch (error) {
      return { draft, problem: problemOf(error) }
    }
  }
  async function assertType(input: BulkLeaveInput) {
    const type = await t.leaveTypes.findOne({ id: input.typeId })
    const issue = !type ? __('kayıt bulunamadı') : type.requires_document === 1 ? __('belge isteyen izin toplu verilmez') : ''
    if (issue) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'typeId', message: issue }])
  }
  const preview: QueryHandlerRegistration<BulkLeaveInput & { departmentId?: string }, BulkLeaveRowDto[]> = {
    query: PreviewBulkLeave,
    access: BULK,
    validate(raw) {
      const r = new InputReader(raw)
      const value = readInput(r)
      const departmentId = r.text('departmentId', { pattern: ID }) || undefined
      r.done()
      return { ...value, ...(departmentId ? { departmentId } : {}) }
    },
    async handle(input, ctx) {
      await assertType(input)
      const names = new Map((await t.departments.find({})).map((d) => [d.id, d.name]))
      const out: BulkLeaveRowDto[] = []
      for (const e of await people(ctx)) {
        if (input.departmentId && e.department_id !== input.departmentId) continue
        const { draft, problem } = await plan(input, e)
        out.push({ employeeId: e.id, number: e.number, name: e.name, department: names.get(e.department_id ?? '') ?? '', days: draft.days ?? '', problem })
      }
      return out
    },
  }
  const create: CommandHandlerRegistration<BulkLeaveInput & { employeeIds: readonly string[] }, { created: number; skipped: readonly string[] }> = {
    command: CreateBulkLeave,
    access: BULK,
    validate(raw) {
      const r = new InputReader(raw)
      const value = readInput(r)
      const ids = (raw as { employeeIds?: unknown } | null)?.employeeIds
      const employeeIds = Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === 'string' && ID.test(x)))] : []
      if (!employeeIds.length) r.issues.push({ path: 'employeeIds', message: __('en az bir personel seçin') })
      if (employeeIds.length > MAX_PEOPLE) r.issues.push({ path: 'employeeIds', message: __('en çok {max} kişi seçilebilir', { max: MAX_PEOPLE }) })
      r.done()
      return { ...value, employeeIds }
    },
    async handle(input, ctx: HandlerContext) {
      await assertType(input)
      const chosen = new Set(input.employeeIds)
      const skipped: string[] = []
      let created = 0
      for (const e of (await people(ctx)).filter((x) => chosen.has(x.id))) {
        const { draft, problem } = await plan(input, e)
        if (problem) {
          skipped.push(`${e.name}: ${problem}`)
          continue
        }
        const now = ctx.now().toISOString()
        const row: LeaveRequestRow = {
          id: ctx.newId(),
          company_id: ctx.companyId!,
          number: await ctx.sequences.next(LeaveRequestSequence.code),
          ...draft,
          document_no: '',
          reason: input.reason ?? '',
          approver_user_id: ctx.principal?.userId ?? null,
          reject_reason: '',
          status: 'approved',
          approval_request_id: null,
          approval_note: '',
          version: 1,
          created_at: now,
          updated_at: now,
        }
        await t.leaveRequests.insert(row)
        ctx.audit.resource('hr.leave-request', row.id)
        await announceLeave(t, ctx, 'approve', row, row)
        created++
      }
      return { created, skipped }
    },
  }
  return { queries: [preview], commands: [create] }
}
