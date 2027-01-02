/**
 * Dönemin hesaplanması, kesinleşmesi ve geri alınması (iş kuralları 1-7, 9, 10). Satırlar hesapta yazılır, girişlere
 * dönülünce silinir. Kesinleştirme avans ve icra kalanlarını düşer, ödeme taleplerini açar ve olayı yayımlar.
 */
import { ConflictError, DomainError, NotFoundError, ValidationError, type Money, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { CanPostPayrollOnDate, CheckPeriod, PayrollPostedV1, PayrollReversedV1, type ItemAccountRole, type PayrollDeductionAccount, type PayrollDeductionV1, type PeriodCheckDto, type PeriodStatus } from '../contracts/index.ts'
import { monthEnd, monthStart } from '../domain/calendar.ts'
import { max, min, sum, tl, ZERO, type ParameterCode } from '../domain/legal.ts'
import { calculateSlip, minimumTaxBase, requiredParameters, type Deduction, type Earning, type SgkStatus, type Slip } from '../domain/slip.ts'
import type { AdjustmentRow } from './adjustment.ts'
import type { AdvanceRow } from './advance.ts'
import type { ContractRow } from './contract.ts'
import type { Ctx, PayrollDeps, Person } from './deps.ts'
import type { GarnishmentRow } from './garnishment.ts'
import type { IncentiveRow } from './incentive.ts'
import type { ItemRow } from './item.ts'
import { legalReader, missingText } from './legal-values.ts'
import { monthlyWage } from './monthly-wage.ts'
import type { PeriodRow, PeriodSteps } from './period.ts'
import { periodRetro, retroRunsOver } from './retro-run.ts'
import { loadSettings } from './settings.ts'
import { recurringAmount, runsIn, type Basis } from '../domain/monthly-work.ts'
import { requestDeductions, withdrawDeductions } from './deduction-payments.ts'
import type { RecurringItemRow } from './recurring-rows.ts'
import type { SlipRow } from './slip.ts'
import type { TimesheetRow } from './timesheet.ts'
import { fillPeriod, monthPeople, requireAllPeople } from './timesheet-fill.ts'
import { baseBeforeSlip, contractAt, yearRecords } from './year-base.ts'

const PERIOD = 'payroll.period'

/** Taksit yukarı yuvarlanır; son taksit kalan kadardır, kuruş kalmaz. */
const installmentOf = (amount: string, count: number): Money => tl('0.01').multiply(Math.ceil(tl(amount).amount / count))
const months = (month: string): string[] => Array.from({ length: Number(month.slice(5)) - 1 }, (_, i) => `${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`)
const MINIMUM: readonly ParameterCode[] = ['asgari_ucret_brut', 'sgk_isci_orani', 'issizlik_isci']

interface Candidate {
  readonly person: Person
  readonly contract: ContractRow
  readonly incentive: IncentiveRow | undefined
  readonly slip: Slip
  readonly prior: Money
  readonly timesheet: TimesheetRow
}
interface Draft {
  readonly check: PeriodCheckDto
  readonly slips: readonly Candidate[]
}

const groupBy = <T extends { employee_id: string }>(rows: readonly T[]) => {
  const map = new Map<string, T[]>()
  for (const row of rows) map.set(row.employee_id, [...(map.get(row.employee_id) ?? []), row])
  return (id: string) => map.get(id) ?? []
}

/** Dönemi yazmadan hesaplar; engeller tek seferde toplanır, kullanıcı hepsini birden görür. */
export async function draftPeriod(deps: PayrollDeps, period: PeriodRow): Promise<Draft> {
  const { t } = deps
  const { month } = period
  const [from, to] = [monthStart(month), monthEnd(month)]
  const blockers: string[] = []
  const warnings: string[] = []

  const waiting = await t.periods.select({ where: { month: { before: month }, status: { not: 'posted' } }, orderBy: [['month', 'asc']] })
  if (waiting.length) blockers.push(__('Önceki dönemler kesinleşmedi: {month}. Vergi matrahı aydan aya biriktiği için sırayla kesinleştirin.', { month: waiting.map((p) => p.month).join(', ') }))

  const people = await monthPeople(deps, month)
  const names = new Map(people.map((p) => [p.employeeId, p.name]))
  const settings = await loadSettings(t.settings)
  const read = await legalReader(t)
  const legal = read(from)
  const records = await yearRecords(t, month)
  const timesheets = new Map((await t.timesheets.find({ period_id: period.id })).map((r) => [r.employee_id, r]))
  const items = new Map((await t.items.find()).map((r) => [r.id, r]))
  const incentives = new Map((await t.incentives.find()).map((r) => [r.id, r]))
  const adjustments = await t.adjustments.find({ period_id: period.id })
  const adjusted = groupBy(adjustments)
  const recurring = groupBy((await t.recurringItems.find({}, { orderBy: [['from_month', 'asc']] })).filter((r) => runsIn(r, month)))
  const advances = groupBy((await t.advances.find({}, { orderBy: [['paid_on', 'asc']] })).filter((a) => a.paid_on <= to && !tl(a.remaining).isZero()))
  const garnishments = groupBy((await t.garnishments.find({ is_active: 1 })).filter((g) => g.received_on <= to && (g.kind === 'alimony' || !tl(g.remaining).isZero())))

  const retro = await periodRetro(t, period.id)
  if ([...retro.keys()].some((id) => !names.has(id))) blockers.push(__('Fark bordrosunda bu ay çalışmayan personel var; fark bordrosunun onayını geri alıp personeli çıkarın.'))
  for (const id of new Set(adjustments.map((a) => a.employee_id)))
    if (!names.has(id)) blockers.push(__('Bu ay çalışmayan bir personele değişken giriş yapılmış; girişi silin.'))

  const ready: Array<{ person: Person; contract: ContractRow; timesheet: TimesheetRow; incentive: IncentiveRow | undefined }> = []
  for (const person of people) {
    const contract = contractAt(records.contracts, person.employeeId, to)
    const timesheet = timesheets.get(person.employeeId)
    if (!contract) blockers.push(__('{name}: ücret tanımı yok.', { name: person.name }))
    if (!timesheet) blockers.push(__('{name}: puantajı yok.', { name: person.name }))
    if (!person.sgkNo) warnings.push(__('{name}: SGK sicil numarası boş.', { name: person.name }))
    if (timesheet?.source === 'auto' && timesheet.note) warnings.push(`${person.name}: ${timesheet.note}`)
    if (!contract || !timesheet) continue
    const chosen = contract.incentive_id ? incentives.get(contract.incentive_id) : undefined
    const valid = chosen && chosen.is_active === 1 && chosen.valid_from <= from && (!chosen.valid_to || chosen.valid_to >= from)
    if (chosen && !valid) warnings.push(__('{name}: {code} teşviki bu ay geçerli değil, uygulanmadı.', { name: person.name, code: chosen.code }))
    ready.push({ person, contract, timesheet, incentive: valid ? chosen : undefined })
  }

  const missing = new Set<string>()
  for (const { person, contract, timesheet } of ready) {
    const own = [...adjusted(person.employeeId), ...recurring(person.employeeId)].map((a) => items.get(a.item_id)!)
    const codes = requiredParameters({
      status: contract.sgk_status as SgkStatus,
      disability: contract.disability_degree,
      meal: own.some((i) => i.is_meal === 1),
      insurance: own.some((i) => i.tax_relief === 'insurance'),
      overtime: !!timesheet.overtime_hours,
      excess: !!timesheet.excess_hours,
      execution: garnishments(person.employeeId).some((g) => g.kind === 'execution'),
    })
    for (const text of missingText(legal, codes)) missing.add(text)
  }
  const earlier = months(month).map((m) => read(monthStart(m)))
  if (ready.length) for (const l of earlier) for (const text of missingText(l, MINIMUM)) missing.add(text)
  blockers.push(...missing)
  const check = { people: people.length, timesheets: timesheets.size, blockers, warnings }
  if (blockers.length) return { check, slips: [] }

  const minimumPrior = sum(earlier.map(minimumTaxBase))
  const slips: Candidate[] = []
  for (const { person, contract, timesheet, incentive } of ready) {
    const id = person.employeeId
    const base = baseBeforeSlip(records, id, month)
    try {
      const slip = calculateSlip(legal, {
        days: timesheet.sgk_days ?? 0,
        workedDays: timesheet.worked_days ?? 0,
        status: contract.sgk_status as SgkStatus,
        sgkUsed: base.sgkUsed,
        disability: contract.disability_degree,
        // Asgari ücretli her zaman brüt asgari ücretten hesaplanır.
        wage: { type: contract.is_minimum_wage ? 'gross' : (contract.wage_type as 'gross' | 'net'), monthly: monthlyWage(contract, legal, settings.monthlyHours) },
        monthlyHours: settings.monthlyHours,
        overtimeHours: timesheet.overtime_hours,
        excessHours: timesheet.excess_hours,
        holidayWorkDays: timesheet.holiday_work_days,
        ...entries(adjusted(id), recurring(id), timesheet, items),
        besRate: contract.bes_rate,
        advances: advances(id).map(({ id, number, amount, installments, remaining }: AdvanceRow) => ({ id, number, installment: min(installmentOf(amount, installments), tl(remaining)) })),
        garnishments: garnishments(id).map((g: GarnishmentRow) => ({ id: g.id, kind: g.kind as 'execution' | 'alimony', fileNo: g.file_no, priority: g.priority, due: tl(g.kind === 'alimony' ? g.monthly_amount : g.remaining), rate: g.rate })),
        incentive: incentive ? { method: incentive.method as 'points' | 'share', rate: incentive.rate, base: incentive.base as 'actual' | 'minimum' } : null,
        retro: retro.get(id) ?? [],
        year: { prior: base.taxBase, minimumPrior },
        insurance: { yearlyLimit: legal.money('asgari_ucret_brut').multiply(12), used: base.insuranceRelief },
      })
      slips.push({ person, contract, incentive, slip, prior: base.taxBase, timesheet })
    } catch (error) {
      if (!(error instanceof DomainError)) throw error
      blockers.push(`${person.name}: ${error.message}`)
    }
  }
  return { check, slips }
}

function entries(once: readonly AdjustmentRow[], monthly: readonly RecurringItemRow[], sheet: TimesheetRow, items: ReadonlyMap<string, ItemRow>): { earnings: Earning[]; deductions: Deduction[] } {
  const earnings: Earning[] = []
  const deductions: Deduction[] = []
  const days = { sgk: sheet.sgk_days ?? 0, worked: sheet.worked_days ?? 0 }
  const rows = [
    ...once.map((r) => ({ item: items.get(r.item_id)!, sourceId: null as string | null, quantity: null as string | null, amount: tl(r.amount) })),
    ...monthly.map((r) => ({ item: items.get(r.item_id)!, sourceId: r.id, quantity: r.basis === 'fixed' ? null : String(r.basis === 'worked' ? days.worked : days.sgk), amount: recurringAmount(r.amount, r.basis as Basis, days) })),
  ].filter((r) => !r.amount.isZero())
  for (const { item, sourceId, quantity, amount } of rows) {
    const common = { code: item.code, name: item.name, itemId: item.id, sourceId, amount }
    if (item.kind === 'earning')
      earnings.push({ ...common, quantity, sgk: item.sgk_subject === 1, income: item.gv_subject === 1, stamp: item.dv_subject === 1, meal: item.is_meal === 1 })
    else deductions.push({ ...common, relief: item.tax_relief as Deduction['relief'] })
  }
  return { earnings, deductions }
}

async function writeSlips(deps: PayrollDeps, ctx: HandlerContext, period: PeriodRow, slips: readonly Candidate[]) {
  const text = (m: Money) => m.toDecimalString()
  for (const { person, contract, incentive, slip: s, prior, timesheet } of slips) {
    const id = ctx.newId()
    const starts = person.employments.map((e) => e.startDate).filter((d) => d.startsWith(period.month))
    const ends = person.employments.flatMap((e) => e.endDate ?? []).filter((d) => d.startsWith(period.month))
    const row: SlipRow = {
      id,
      company_id: ctx.companyId!,
      period_id: period.id,
      month: period.month,
      employee_id: person.employeeId,
      employee_no: person.number,
      employee_name: person.name,
      department: person.department,
      cost_center: person.costCenter,
      contract_id: contract.id,
      sgk_workplace: person.sgkWorkplace,
      sgk_no: person.sgkNo,
      sgk_status: contract.sgk_status,
      started_on: starts[0] ?? null,
      ended_on: ends.at(-1) ?? null,
      days: timesheet.sgk_days ?? 0,
      missing_days: (timesheet.unpaid_leave_days ?? 0) + (timesheet.sick_days ?? 0),
      missing_day_code: timesheet.missing_day_code,
      gross: text(s.gross),
      sgk_base: text(s.sgkBase),
      sgk_employee: text(s.sgkEmployee),
      unemployment_employee: text(s.unemploymentEmployee),
      insurance_relief: text(s.insuranceRelief),
      gv_base: text(s.taxBase),
      gv_prior: text(prior),
      gv: text(s.tax),
      gv_exemption: text(s.taxExemption),
      dv: text(s.stamp),
      dv_exemption: text(s.stampExemption),
      net: text(s.net),
      deductions: text(s.deductions),
      payable: text(s.payable),
      sgk_employer: text(s.sgkEmployer),
      unemployment_employer: text(s.unemploymentEmployer),
      incentive_code: incentive?.code ?? '',
      incentive_law: incentive?.law_no ?? '',
      incentive_document: incentive?.document_type ?? '',
      incentive_amount: text(s.incentiveAmount),
      employer_cost: text(s.employerCost),
      emailed_to: '',
      viewed_at: null,
      created_at: ctx.now().toISOString(),
    }
    await deps.t.slips.insert(row)
    for (const [i, line] of s.lines.entries())
      await deps.t.slipLines.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        slip_id: id,
        sequence: i + 1,
        kind: line.kind,
        code: line.code,
        name: line.name,
        item_id: line.itemId,
        source_id: line.sourceId,
        quantity: line.quantity,
        amount: text(line.amount),
      })
  }
}

async function removeSlips(deps: PayrollDeps, period: PeriodRow) {
  for (const slip of await deps.t.slips.find({ period_id: period.id })) {
    await deps.t.slipLines.delete({ slip_id: slip.id })
    await deps.t.slips.delete({ id: slip.id })
  }
}

/** Kesilen taksit ve icrayı kalandan düşer; geri almada `sign` = -1 ile ekler. */
async function settleSources(deps: PayrollDeps, ctx: HandlerContext, slips: readonly SlipRow[], sign: 1 | -1) {
  const patch = (remaining: string | null, amount: string) => ({
    remaining: max(tl(remaining).subtract(tl(amount).multiply(sign)), ZERO).toDecimalString(),
    updated_at: ctx.now().toISOString(),
  })
  for (const slip of slips)
    for (const line of await deps.t.slipLines.find({ slip_id: slip.id })) {
      if (!line.source_id) continue
      if (line.code === 'AVANS') {
        const row = (await deps.t.advances.lockForUpdate({ id: line.source_id }))!
        await deps.t.advances.updateVersioned({ id: row.id }, row.version, patch(row.remaining, line.amount))
      } else if (line.code === 'ICRA') {
        const row = (await deps.t.garnishments.lockForUpdate({ id: line.source_id }))!
        await deps.t.garnishments.updateVersioned({ id: row.id }, row.version, patch(row.remaining, line.amount))
      }
    }
}

const COST: ReadonlyArray<readonly [string, (s: SlipRow) => Money]> = [
  ['gross', (s) => tl(s.gross)],
  ['sgkEmployee', (s) => tl(s.sgk_employee)],
  ['unemploymentEmployee', (s) => tl(s.unemployment_employee)],
  ['incomeTax', (s) => tl(s.gv).subtract(tl(s.gv_exemption))],
  ['stampTax', (s) => tl(s.dv).subtract(tl(s.dv_exemption))],
  ['deductions', (s) => tl(s.deductions)],
  ['payable', (s) => tl(s.payable)],
  ['sgkEmployer', (s) => tl(s.sgk_employer)],
  ['unemploymentEmployer', (s) => tl(s.unemployment_employer)],
  ['incentive', (s) => tl(s.incentive_amount)],
  ['employerCost', (s) => tl(s.employer_cost)],
]
/** Masraf merkezi bazında toplamlar; olay ve gider raporu aynı kırılımı kullanır. */
export function costCenters(slips: readonly SlipRow[]) {
  return [...new Set(slips.map((s) => s.cost_center))].sort().map((costCenter) => {
    const own = slips.filter((s) => s.cost_center === costCenter)
    const totals = Object.fromEntries(COST.map(([key, of]) => [key, sum(own.map(of)).toDecimalString()]))
    return { costCenter, employees: own.length, ...totals } as { costCenter: string; employees: number } & Record<CostKey, string>
  })
}
const LINE_ACCOUNTS: Readonly<Record<string, PayrollDeductionAccount>> = { AVANS: 'advance', ICRA: 'garnishment', NAFAKA: 'garnishment', BES: 'pension' }
/** Kesintilerin masraf merkezi ve muhasebe karşılığı bazında dökümü; toplamı merkezin `deductions` tutarıdır. */
async function deductionLines(deps: PayrollDeps, slips: readonly SlipRow[]): Promise<(costCenter: string) => PayrollDeductionV1[]> {
  const items = new Map((await deps.t.items.find()).map((i) => [i.id, i.account_role as ItemAccountRole | null]))
  const totals = new Map<string, Map<PayrollDeductionAccount, Money>>()
  for (const slip of slips) {
    const own = totals.get(slip.cost_center) ?? new Map<PayrollDeductionAccount, Money>()
    totals.set(slip.cost_center, own)
    for (const line of await deps.t.slipLines.find({ slip_id: slip.id, kind: 'deduction' })) {
      const account = (line.item_id ? items.get(line.item_id) : LINE_ACCOUNTS[line.code]) ?? 'other'
      own.set(account, (own.get(account) ?? ZERO).add(tl(line.amount)))
    }
  }
  return (costCenter) => [...(totals.get(costCenter) ?? [])].map(([account, amount]) => ({ account, amount: amount.toDecimalString() }))
}
export type CostKey = 'gross' | 'sgkEmployee' | 'unemploymentEmployee' | 'incomeTax' | 'stampTax' | 'deductions' | 'payable' | 'sgkEmployer' | 'unemploymentEmployer' | 'incentive' | 'employerCost'

const slipsOf = (deps: PayrollDeps, period: PeriodRow) => deps.t.slips.find({ period_id: period.id }, { orderBy: [['employee_no', 'asc']] })

export function periodSteps(deps: PayrollDeps): PeriodSteps {
  const { t } = deps
  const steps: Partial<Record<Parameters<PeriodSteps['run']>[0], (row: PeriodRow, ctx: HandlerContext) => Promise<Partial<PeriodRow>>>> = {
    async calculate(row, ctx) {
      await requireAllPeople(ctx)
      await fillPeriod(deps, ctx, row)
      const { check, slips } = await draftPeriod(deps, row)
      if (check.blockers.length) throw new ValidationError(__('Bordro hesaplanamadı. {blockers}', { blockers: check.blockers.join(' ') }))
      if (!slips.length) throw new ValidationError(__('Bu ay çalışan personel yok.'))
      await removeSlips(deps, row)
      await writeSlips(deps, ctx, row, slips)
      const total = (of: (s: Slip) => Money) => sum(slips.map((s) => of(s.slip))).toDecimalString()
      return { employee_count: slips.length, gross_total: total((s) => s.gross), net_total: total((s) => s.payable), cost_total: total((s) => s.employerCost) }
    },
    async reopen(row, ctx) {
      await removeSlips(deps, row)
      const paid = await t.terminations.select({ where: { status: 'approved', after_slip: 1, last_day: { from: row.month, before: `${row.month}~` } } })
      if (paid.length) await ctx.activity.note(PERIOD, row.id, sourceText('{number} çıkış hesabının vergisi silinen bordro satırına göre bulunmuştu; satır değişirse farkını denetleyin.', { number: paid.map((x) => x.number).join(', ') }))
      return { employee_count: null, gross_total: null, net_total: null, cost_total: null }
    },
    async post(row, ctx) {
      const date = monthEnd(row.month)
      await ctx.extensions.require(CanPostPayrollOnDate, { date, periodId: row.id })
      const slips = await slipsOf(deps, row)
      await settleSources(deps, ctx, slips, 1)
      const payments = deps.s.payments()
      if (payments)
        for (const s of slips)
          if (!tl(s.payable).isZero())
            await payments.request({
              sourceId: s.id,
              sourceNo: row.number,
              payee: s.employee_name,
              amount: s.payable,
              dueDate: row.payment_date ?? monthEnd(row.month),
              description: sourceText('{month} net ücret · {employee_no}', { month: row.month, employee_no: s.employee_no }),
            })
      await requestDeductions(deps, row, slips)
      const deductions = await deductionLines(deps, slips)
      ctx.publish(PayrollPostedV1, {
        periodId: row.id,
        number: row.number,
        month: row.month,
        date,
        costCenters: costCenters(slips).map((c) => ({ ...c, deductionLines: deductions(c.costCenter) })),
      })
      return { posted_on: localDate(ctx.now()), reverse_reason: '' }
    },
    async reverse(row, ctx) {
      const date = monthEnd(row.month)
      await ctx.extensions.require(CanPostPayrollOnDate, { date, periodId: row.id })
      const later = await t.periods.select({ where: { month: { from: `${row.month}~` }, status: { not: 'open' } } })
      if (later.length) throw new ConflictError(__('Sonraki dönem hesaplanmış ({month}); önce o dönemi girişlere geri alın.', { month: later.map((p) => p.month).join(', ') }))
      const retro = await retroRunsOver(t, row.month)
      if (retro.length) throw new ConflictError(__('Bu ayın ücret farkı hesaplanmış ({retro}); önce fark bordrosunun onayını geri alın.', { retro: retro.join(', ') }))
      const slips = await slipsOf(deps, row)
      const payments = deps.s.payments()
      if (payments) for (const s of slips) if (!tl(s.payable).isZero()) await payments.cancel(s.id)
      await withdrawDeductions(deps, row, slips)
      await settleSources(deps, ctx, slips, -1)
      ctx.publish(PayrollReversedV1, { periodId: row.id, number: row.number, month: row.month, date, reason: row.reverse_reason })
      // Düzeltilen pusula yeniden dağıtılır.
      for (const s of slips) if (s.emailed_to || s.viewed_at) await t.slips.update({ id: s.id }, { emailed_to: '', viewed_at: null })
      return { posted_on: null, slips_sent_at: null }
    },
  }
  return {
    run: async (id, row, ctx) => (await steps[id]?.(row, ctx)) ?? {},
    async opened(row, ctx) {
      await requireAllPeople(ctx)
      await fillPeriod(deps, ctx, row)
    },
  }
}

const FINISHED: readonly PeriodStatus[] = ['approved', 'posted']

/** Dönemin denetimi: hesaplanmadan önce engeller ve uyarılar gösterilir. */
export async function checkPeriod(deps: PayrollDeps, ctx: Ctx, period: PeriodRow): Promise<PeriodCheckDto> {
  if ((FINISHED as readonly string[]).includes(period.status)) return { people: period.employee_count ?? 0, timesheets: await deps.t.timesheets.count({ period_id: period.id }), blockers: [], warnings: [] }
  await requireAllPeople(ctx)
  return (await draftPeriod(deps, period)).check
}

export const checkPeriodHandler = (deps: PayrollDeps): QueryHandlerRegistration<{ periodId: string }, PeriodCheckDto> => ({
  query: CheckPeriod,
  access: { permission: `${PERIOD}.read` },
  validate(input) {
    const r = new InputReader(input)
    const periodId = r.text('periodId', { required: true, pattern: ID }) ?? ''
    r.done()
    return { periodId }
  },
  async handle({ periodId }, ctx) {
    const period = await deps.t.periods.findOne({ id: periodId })
    if (!period) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
    return checkPeriod(deps, ctx, period)
  },
})
