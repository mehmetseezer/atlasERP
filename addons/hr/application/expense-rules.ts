/** Masraf talebinin iş kuralları: satır denetimi, kimin onayladığı, uyarılar ve onaydan sonra yayımlanan olaylar. */
import { NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { ExpenseApprovedV1, ExpenseCancelledV1, GetExpenseCheck, type ExpenseCheckDto, type ExpenseLineInput } from '../contracts/index.ts'
import { expenseLineIssues, overLimit } from '../domain/expense.ts'
import { isDate } from '../domain/leave.ts'
import { findExpenseLines } from './expense-line.ts'
import { canDecide, managerOf, staffScope } from './people.ts'
import type { ExpenseRow, StaffTables } from './rows.ts'

export type ExpenseStepId = 'submit' | 'approve' | 'reject' | 'pay' | 'cancel'
const READ_ALL = 'hr.expense.read-all'
const DECIDERS = sourceText('Bunu personelin yöneticisi ya da insan kaynakları yapar; kişi kendi masrafı için yapamaz.')
const dmy = (iso: string) => iso.split('-').reverse().join('.')

export async function assertExpenseLines(t: StaffTables, ctx: Pick<HandlerContext, 'now'>, lines: readonly ExpenseLineInput[]): Promise<void> {
  const categories = new Map((await t.expenseCategories.find({})).map((c) => [c.id, c]))
  const issues = [
    ...lines.flatMap((l, i) => [
      ...(isDate(l.spentOn) ? [] : [{ path: `lines.${i}.spentOn`, message: __('geçerli bir tarih değil') }]),
      ...(!l.id && categories.get(l.categoryId)?.active === 0 ? [{ path: `lines.${i}.categoryId`, message: __('masraf türü pasif') }] : []),
      ...(categories.get(l.categoryId)?.receipt_required === 1 && !l.receiptNo ? [{ path: `lines.${i}.receiptNo`, message: __('bu masraf türünde zorunlu') }] : []),
    ]),
    ...expenseLineIssues(lines, localDate(ctx.now())),
  ]
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Düğmenin kuralı ve durumla birlikte yazdığı alanlar. */
export async function expenseStepValues(t: StaffTables, ctx: HandlerContext, row: ExpenseRow, id: ExpenseStepId, financePays: boolean): Promise<Partial<ExpenseRow>> {
  const employee = await t.employees.findOne({ id: row.employee_id })
  if (id === 'submit') return { approver_user_id: (employee && (await managerOf(t, employee))?.user_id) ?? null, reject_reason: '' }
  if (id === 'pay' && financePays) throw new ValidationError(__('Ödemeyi finans yapar: Finans › Ödeme talepleri ekranından ödenince masraf kendiliğinden "Ödendi" olur.'), [])
  // Kişi onaylanmamış talebini kendisi geri çekebilir.
  if (id === 'cancel' && row.status !== 'approved') return {}
  if (!(await canDecide(ctx, row, employee, READ_ALL))) throw new ValidationError(__(DECIDERS), [])
  return {}
}

/** Üst departmandan gelen masraf merkezi kodu */
async function costCenterOf(t: StaffTables, departmentId: string | null): Promise<string> {
  const units = new Map((await t.departments.find({})).map((d) => [d.id, d]))
  const seen = new Set<string>()
  for (let unit = units.get(departmentId ?? ''); unit && !seen.has(unit.id); unit = units.get(unit.parent_id ?? '')) {
    if (unit.cost_center) return unit.cost_center
    seen.add(unit.id)
  }
  return ''
}

/** Onay ve onaylı talebin iptali olayla duyurulur; personele bildirim gider. */
export async function announceExpense(t: StaffTables, ctx: HandlerContext, on: ExpenseStepId, after: ExpenseRow, before: ExpenseRow): Promise<void> {
  const employee = await t.employees.findOne({ id: after.employee_id })
  const date = localDate(ctx.now())
  if (on === 'approve')
    ctx.publish(
      ExpenseApprovedV1,
      {
        expenseId: after.id,
        number: after.number,
        employeeId: after.employee_id,
        date,
        costCenter: await costCenterOf(t, employee?.department_id ?? null),
        amount: after.amount_total ?? '0',
        taxAmount: after.tax_amount_total ?? '0',
      },
      { aggregateId: after.id }
    )
  if (on === 'cancel' && before.status === 'approved')
    ctx.publish(ExpenseCancelledV1, { expenseId: after.id, number: after.number, employeeId: after.employee_id, date }, { aggregateId: after.id })
  const title = { approve: __('Masraf talebiniz onaylandı'), reject: __('Masraf talebiniz reddedildi'), cancel: __('Masraf talebiniz iptal edildi'), pay: __('Masrafınız ödendi') }[on as string]
  if (title && employee?.user_id)
    await ctx.notifications.notify([employee.user_id], {
      kind: `hr.expense-${on}`,
      title,
      body: [after.number, after.subject, on === 'reject' ? after.reject_reason : ''].filter(Boolean).join(' · '),
      link: `/hr/expenses/${after.id}`,
      resource: { type: 'hr.expense', id: after.id },
    })
}

async function warningsOf(t: StaffTables, row: ExpenseRow): Promise<string[]> {
  const lines = await findExpenseLines(t.expenseLines, row.id)
  const categories = new Map((await t.expenseCategories.find({})).map((c) => [c.id, c]))
  const warnings = overLimit(lines, (id) => categories.get(id)?.daily_limit ?? null).map(
    (o) => __('{name}, {spentOn}: {total} TL günlük üst sınırı ({limit} TL) aşıyor.', { name: categories.get(o.categoryId)?.name ?? '', spentOn: dmy(o.spentOn), total: o.total, limit: o.limit })
  )
  // Aynı fişin ikinci kez istenmesi: numara, tarih ve tutar aynıysa.
  const closed = new Set((await t.expenses.select({ where: { status: { in: ['rejected', 'cancelled'] } } })).map((x) => x.id))
  for (const l of lines) {
    if (!l.receiptNo) continue
    const twin = (await t.expenseLines.find({ receipt_no: l.receiptNo, spent_on: l.spentOn })).find((x) => x.id !== l.id && Number(x.amount) === Number(l.amount) && !closed.has(x.expense_id))
    if (twin) warnings.push(__('{receiptNo} numaralı fiş {id}.', { receiptNo: l.receiptNo, id: twin.expense_id === row.id ? __('bu talepte iki kez girilmiş') : `${(await t.expenses.findOne({ id: twin.expense_id }))?.number ?? __('başka')} talebinde de var` }))
  }
  if (row.status === 'submitted' && !row.approver_user_id) warnings.push(__('Personelin sistem kullanıcısı olan bir yöneticisi yok; talebi insan kaynakları onaylar.'))
  return [...new Set(warnings)]
}

export function expenseCheckHandler(t: StaffTables, financePays: () => boolean): QueryHandlerRegistration<{ id: string }, ExpenseCheckDto> {
  return {
    query: GetExpenseCheck,
    access: { permission: 'hr.expense.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const row = await t.expenses.findOne({ id })
      const team = await staffScope(ctx, t, READ_ALL)
      if (!row || (team && !team.includes(row.employee_id) && row.approver_user_id !== ctx.principal?.userId)) throw new NotFoundError(__('Masraf talebi bulunamadı.'))
      const open = ['draft', 'submitted', 'pending_approval'].includes(row.status)
      return {
        canDecide: await canDecide(ctx, row, await t.employees.findOne({ id: row.employee_id }), READ_ALL),
        financePays: financePays(),
        warnings: open ? await warningsOf(t, row) : [],
      }
    },
  }
}
