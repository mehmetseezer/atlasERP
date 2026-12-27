/** Kıdem, ihbar ve izin ücreti hesabı (iş kuralı 8): kayıt her yazıldığında ve onayda çalışır. */
import { AuthorizationError, ConflictError, DomainError, ValidationError, type Money, __, sourceText } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration, type HandlerContext, type InputIssue } from '@atlas/sdk'
import { CanPostPayrollOnDate, TerminationCalculatedV1, TerminationMachine, TerminationReversedV1, type TerminationInput } from '../contracts/index.ts'
import { max, tl, ZERO } from '../domain/legal.ts'
import { sgkLimits, MONTH_DAYS, type SgkStatus } from '../domain/slip.ts'
import { calculateTermination, terminationParameters } from '../domain/termination.ts'
import type { PayrollDeps } from './deps.ts'
import { legalReader, missingText } from './legal-values.ts'
import { monthlyWage } from './monthly-wage.ts'
import type { RecordRules } from './rules.ts'
import { loadSettings } from './settings.ts'
import { TerminationSequence, type TerminationRow, type TerminationSteps } from './termination.ts'
import { requireAllPeople } from './timesheet-fill.ts'
import { baseBeforeTermination, contractAt, yearRecords } from './year-base.ts'

const RESOURCE = 'payroll.termination'

type Facts = Pick<TerminationRow, 'employee_id' | 'hired_on' | 'last_day' | 'monthly_wage' | 'benefits' | 'severance_due' | 'notice_due' | 'unused_leave_days'>

/** Çıplak brüt ücret: verilmediyse ücret tanımından; net ücretlide son bordrodaki brütün aylık karşılığından */
export async function grossWage(deps: PayrollDeps, x: Pick<Facts, 'employee_id' | 'monthly_wage'>, contract: Parameters<typeof monthlyWage>[0] & { wage_type: string }, legal: Parameters<typeof monthlyWage>[1]): Promise<Money> {
  if (x.monthly_wage) return tl(x.monthly_wage)
  const { monthlyHours } = await loadSettings(deps.t.settings)
  if (contract.wage_type === 'gross' || contract.is_minimum_wage) return monthlyWage(contract, legal, monthlyHours)
  const [last] = await deps.t.slips.find({ employee_id: x.employee_id }, { orderBy: [['month', 'desc']], limit: 1 })
  const line = last?.days ? await deps.t.slipLines.findOne({ slip_id: last.id, code: 'UCRET' }) : undefined
  if (!line) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'monthlyWage', message: __('net ücretli personelin hesaplanmış bordrosu yok; aylık brüt ücreti yazın') }])
  return tl('0.01').multiply(Math.round((tl(line.amount).amount * MONTH_DAYS) / last!.days))
}

async function compute(deps: PayrollDeps, x: Facts, id?: string): Promise<Partial<TerminationRow>> {
  const month = x.last_day.slice(0, 7)
  const records = await yearRecords(deps.t, month, x.employee_id)
  const contract = contractAt(records.contracts, x.employee_id, x.last_day)
  if (!contract) throw new ValidationError(__('Personelin çıkış tarihinde geçerli ücret tanımı yok; önce ücret tanımını girin.'))
  const status = contract.sgk_status as SgkStatus
  const legal = (await legalReader(deps.t))(x.last_day)
  const input = { severanceDue: x.severance_due === 1, noticeDue: x.notice_due === 1, unusedLeaveDays: x.unused_leave_days ?? '0' }
  const missing = missingText(legal, [...terminationParameters({ ...input, status }), ...(contract.is_minimum_wage ? (['asgari_ucret_brut'] as const) : [])])
  if (missing.length) throw new ValidationError(__('Çıkış hesabı yapılamadı. {missing}', { missing: missing.join(' ') }))
  const { taxBase, slip } = baseBeforeTermination(records, x.employee_id, month, id)
  const days = slip?.days ?? Math.min(MONTH_DAYS, Number(x.last_day.slice(8)))
  const sgkRoom = status === 'trainee' || Number(input.unusedLeaveDays) === 0 ? ZERO : max(sgkLimits(legal, days).ceiling.subtract(tl(slip?.sgk_base)), ZERO)
  const wage = await grossWage(deps, x, contract, legal)
  const r = calculateTermination(legal, { ...input, hiredOn: x.hired_on, lastDay: x.last_day, wage, benefits: tl(x.benefits), status, priorTaxBase: taxBase, sgkRoom })
  const text = (m: Money) => m.toDecimalString()
  return {
    monthly_wage: text(wage),
    benefits: text(tl(x.benefits)),
    seniority_days: r.seniorityDays,
    notice_weeks: r.noticeWeeks,
    severance: text(r.severance),
    notice_pay: text(r.noticePay),
    leave_pay: text(r.leavePay),
    sgk_total: text(r.sgk),
    sgk_base: text(r.sgkBase),
    sgk_employer: text(r.sgkEmployer),
    tax_base: text(r.taxBase),
    income_tax: text(r.tax),
    stamp_tax: text(r.stamp),
    net: text(r.net),
    after_slip: slip ? 1 : 0,
  }
}

export const terminationRules = (deps: PayrollDeps): RecordRules<TerminationInput, TerminationRow> => ({
  async write(input, _ctx, before) {
    const issues: InputIssue[] = []
    if (input.lastDay < input.hiredOn) issues.push({ path: 'lastDay', message: __('işe girişten önce olamaz') })
    if (input.unusedLeaveDays === undefined) issues.push({ path: 'unusedLeaveDays', message: __('zorunlu; kalan izin yoksa 0 yazın') })
    const same = (await deps.t.terminations.find({ employee_id: input.employeeId, last_day: input.lastDay })).find((r) => r.id !== before?.id)
    if (same) issues.push({ path: 'lastDay', message: __('bu tarihte çıkış hesabı var ({number})', { number: same.number }) })
    if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
    return compute(deps, {
      employee_id: input.employeeId,
      hired_on: input.hiredOn,
      last_day: input.lastDay,
      monthly_wage: input.monthlyWage ?? null,
      benefits: input.benefits ?? null,
      severance_due: input.severanceDue ? 1 : 0,
      notice_due: input.noticeDue ? 1 : 0,
      unused_leave_days: input.unusedLeaveDays!,
    }, before?.id)
  },
})

const PAYMENT = 'payroll.termination'

export const terminationSteps = (deps: PayrollDeps): TerminationSteps => ({
  async approve(row, ctx) {
    await ctx.extensions.require(CanPostPayrollOnDate, { date: row.last_day, terminationId: row.id })
    const later = await deps.t.slips.select({ where: { employee_id: row.employee_id, month: { from: `${row.last_day.slice(0, 7)}~` } }, limit: 1 })
    if (later.length) throw new ValidationError(__('Personelin çıkıştan sonraki aylarda bordrosu var; çıkış tarihini denetleyin.'))
    const values = await compute(deps, row, row.id)
    const r = { ...row, ...values }
    await requireAllPeople(ctx)
    const person = (await deps.s.people(r.last_day, r.last_day)).find((p) => p.employeeId === r.employee_id)
    if (!person) throw new ValidationError(__('Personelin son çalışma gününde istihdamı yok; çıkış tarihini denetleyin.'))
    if (!tl(r.net).isZero())
      await deps.s.payments()?.request({
        sourceType: PAYMENT,
        sourceId: r.id,
        sourceNo: r.number,
        payee: person.name,
        amount: r.net!,
        dueDate: r.last_day,
        description: sourceText('Çıkış ödemesi · {number}', { number: person.number }),
      })
    ctx.publish(TerminationCalculatedV1, {
      terminationId: r.id,
      number: r.number,
      employeeId: r.employee_id,
      lastDay: r.last_day,
      severance: r.severance!,
      noticePay: r.notice_pay!,
      leavePay: r.leave_pay!,
      net: r.net!,
      costCenter: person.costCenter,
      sgkEmployee: r.sgk_total!,
      sgkEmployer: r.sgk_employer!,
      incomeTax: r.income_tax!,
      stampTax: r.stamp_tax!,
    })
    return { ...values, reverse_reason: '' }
  },
  async reverse(row, ctx, reason) {
    await ctx.extensions.require(CanPostPayrollOnDate, { date: row.last_day, terminationId: row.id })
    // Ayın satırı bu hesaptan sonra bulunduysa vergisi ve prim tavanı bu hesabı katmıştır.
    const month = row.last_day.slice(0, 7)
    if (!row.after_slip && (await deps.t.slips.count({ employee_id: row.employee_id, month })))
      throw new ConflictError(__('{month} bordrosu bu çıkış hesabını katarak hesaplanmış; önce o dönemi girişlere geri alın.', { month }))
    await deps.s.payments()?.cancel(row.id, PAYMENT)
    ctx.publish(TerminationReversedV1, { terminationId: row.id, number: row.number, lastDay: row.last_day, reason })
    return { after_slip: 0, reverse_reason: reason }
  },
})

export interface TerminationOpening {
  readonly employeeId: string
  readonly lastDay: string
  readonly unusedLeaveDays: string
}
/** hr.employee-terminated olayı taslak çıkış hesabı açar; tazminat hakkını kullanıcı işaretler. */
export const OpenTermination = defineCommand<TerminationOpening, void>('payroll.open-termination.v1')

export const openTerminationHandler = (deps: PayrollDeps): CommandHandlerRegistration<TerminationOpening, void> => ({
  command: OpenTermination,
  access: { permission: 'payroll.termination.create' },
  async handle(input, ctx: HandlerContext) {
    if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca olay tüketicilerine açıktır.'))
    if (await deps.t.terminations.count({ employee_id: input.employeeId, last_day: input.lastDay })) return
    const person = (await deps.s.people(input.lastDay, input.lastDay)).find((p) => p.employeeId === input.employeeId)
    const hiredOn = person?.employments.at(-1)?.startDate
    if (!hiredOn) return
    const facts: Facts = {
      employee_id: input.employeeId,
      hired_on: hiredOn,
      last_day: input.lastDay,
      monthly_wage: null,
      benefits: null,
      severance_due: 0,
      notice_due: 0,
      unused_leave_days: Number(input.unusedLeaveDays) > 0 ? input.unusedLeaveDays : '0',
    }
    let values: Partial<TerminationRow> = {}
    let notes = sourceText('Personelin ayrılmasıyla açıldı. Kıdem ve ihbar hakkını ayrılış nedenine göre işaretleyin.')
    try {
      values = await compute(deps, facts)
    } catch (error) {
      // Ücret tanımı ya da parametre eksikse taslak yine açılır; kullanıcı tamamlayıp kaydeder.
      if (!(error instanceof DomainError || error instanceof ValidationError)) throw error
      notes += ` Hesaplanamadı: ${error instanceof ValidationError && error.issues.length ? error.issues.map((i) => i.message).join(', ') : error.message}`
    }
    const now = ctx.now().toISOString()
    const id = ctx.newId()
    await deps.t.terminations.insert({
      id,
      company_id: ctx.companyId!,
      number: await ctx.sequences.next(TerminationSequence.code),
      ...facts,
      seniority_days: null,
      notice_weeks: null,
      severance: null,
      notice_pay: null,
      leave_pay: null,
      sgk_total: null,
      sgk_base: null,
      sgk_employer: null,
      tax_base: null,
      income_tax: null,
      stamp_tax: null,
      net: null,
      after_slip: 0,
      reverse_reason: '',
      ...values,
      notes,
      status: TerminationMachine.initial,
      version: 1,
      created_at: now,
      updated_at: now,
    })
    ctx.audit.resource(RESOURCE, id)
  },
})
