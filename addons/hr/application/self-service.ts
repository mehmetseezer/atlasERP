/** Personel self servis: kişi kendi kaydını okur ve iletişim bilgisini değiştirir. Başkasının kaydına yol yoktur. */
import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import { InputReader, localDate, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetMyStaff, UpdateMyContact, type MyContactInput, type MyStaffDto } from '../contracts/index.ts'
import { toAssetIssue } from './asset-issue.ts'
import { toEmployeeDocument } from './employee-document.ts'
import { employeeChanges, toEmployee } from './employee.ts'
import { toExpense } from './expense.ts'
import { balanceOf } from './leave.ts'
import { toLeaveRequest } from './leave-request.ts'
import { managerOf } from './people.ts'
import type { StaffTables } from './rows.ts'
import { documentGaps, shiftWeek } from './staff-queries.ts'

const USE = { permission: 'hr.self-service.use' } as const
/** Ekranda gösterilen son talepler */
const LIMIT = 10

export function selfServiceHandlers(t: StaffTables) {
  const mine: QueryHandlerRegistration<Record<string, never>, MyStaffDto | null> = {
    query: GetMyStaff,
    access: USE,
    async handle(_input, ctx) {
      const me = ctx.principal?.userId
      const row = me ? await t.employees.findOne({ user_id: me }) : undefined
      if (!row) return null
      const today = localDate(ctx.now())
      const own = { employee_id: row.id }
      const [department, position, manager, balance, leaves, leaveTypes, documents, documentTypes, gaps, assets, expenses, plan] = await Promise.all([
        t.departments.findOne({ id: row.department_id ?? '' }),
        t.positions.findOne({ id: row.position_id ?? '' }),
        managerOf(t, row),
        balanceOf(t, row.id),
        t.leaveRequests.find(own, { orderBy: [['start_date', 'desc']], limit: LIMIT }),
        t.leaveTypes.find({}),
        t.employeeDocuments.find(own, { orderBy: [['issued_on', 'desc']] }),
        t.documentTypes.find({}),
        row.stage === 'active' ? documentGaps(t, [row], today) : [],
        t.assetIssues.find({ ...own, status: 'issued' }, { orderBy: [['issued_on', 'desc']] }),
        t.expenses.find(own, { orderBy: [['created_at', 'desc']], limit: LIMIT }),
        shiftWeek(t, [row], today),
      ])
      const typeName = (types: ReadonlyArray<{ id: string; name: string }>, id: string) => types.find((x) => x.id === id)?.name ?? ''
      return {
        employee: toEmployee(row),
        department: department?.name ?? '',
        position: position?.name ?? '',
        manager: manager?.name ?? '',
        balance,
        leaveRequests: leaves.map((l) => ({ ...toLeaveRequest(l), typeName: typeName(leaveTypes, l.type_id) })),
        documents: documents.map((d) => ({ ...toEmployeeDocument(d), typeName: typeName(documentTypes, d.type_id) })),
        gaps,
        assets: assets.map(toAssetIssue),
        expenses: expenses.map(toExpense),
        week: plan.rows[0]?.cells ?? [],
      }
    },
  }
  const contact: CommandHandlerRegistration<MyContactInput, void> = {
    command: UpdateMyContact,
    access: USE,
    validate(input) {
      const r = new InputReader(input)
      const value = {
        version: r.int('version', { required: true, min: 1 }) ?? 0,
        phone: r.text('phone', { max: 200 }) ?? '',
        address: r.text('address', { max: 2000 }) ?? '',
        emergencyName: r.text('emergencyName', { max: 200 }) ?? '',
        emergencyPhone: r.text('emergencyPhone', { max: 200 }) ?? '',
      }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const me = ctx.principal?.userId
      if (!me) throw new AuthorizationError(__('Bu işlem oturum açmış personele açıktır.'))
      const before = await t.employees.lockForUpdate({ user_id: me })
      if (!before) throw new NotFoundError(__('Kullanıcınız bir personel kaydına bağlı değil.'))
      const patch = {
        phone: input.phone ?? '',
        address: input.address ?? '',
        emergency_name: input.emergencyName ?? '',
        emergency_phone: input.emergencyPhone ?? '',
        updated_at: ctx.now().toISOString(),
      }
      const version = await t.employees.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource('hr.employee', before.id, employeeChanges(before, { ...before, ...patch, version }))
    },
  }
  return { queries: [mine], commands: [contact] }
}
