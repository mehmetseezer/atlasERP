/**
 * Fark bordrosu (ADR-0043): geriye dönük ücret artışının kesinleşmiş aylara düşen farkı. Onaylanan fark, açık dönemin
 * bordrosunda ayrı kazanç satırı olur; primi ait olduğu aylara, vergisi ödendiği aya yazılır.
 */
import { ConflictError, NotFoundError, ratio, ValidationError, type Money } from '@atlas/kernel'
import { ID, InputReader, readPageRequest, tablePage, type CommandHandlerRegistration, type HandlerContext, type InputIssue, type PageRequest, type PageResult, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ApproveRetroRun,
  CreateRetroRun,
  DeleteRetroRun,
  GetRetroRun,
  PageRetroRuns,
  RemoveRetroPerson,
  ReopenRetroRun,
  UpdateRetroRun,
  type RetroRunDetailDto,
  type RetroRunDto,
} from '../contracts/index.ts'
import { addMonths, MONTH, monthStart } from '../domain/calendar.ts'
import { max, rate, sum, tl, ZERO } from '../domain/legal.ts'
import { retroMonth, WAGE_LINES, type RetroMonth } from '../domain/retro-pay.ts'
import type { Retro, SgkStatus } from '../domain/slip.ts'
import type { ContractRow } from './contract.ts'
import type { PayrollDeps } from './deps.ts'
import { legalReader } from './legal-values.ts'
import { monthlyWage } from './monthly-wage.ts'
import type { PeriodRow } from './period.ts'
import { loadSettings } from './settings.ts'
import type { SlipRow } from './slip.ts'
import type { PayrollTables } from './tables.ts'
import { monthPeople, requireAllPeople } from './timesheet-fill.ts'

export type RetroRunRow = {
  id: string
  company_id: string
  number: string
  from_month: string
  to_month: string
  reason: string
  status: 'draft' | 'approved'
  period_id: string | null
  skipped: string
  gross_total: string
  version: number
  created_at: string
  updated_at: string
}
export type RetroPersonRow = { id: string; company_id: string; run_id: string; employee_id: string; employee_no: string; employee_name: string; old_wage: string; new_wage: string }
export type RetroLineRow = {
  id: string
  company_id: string
  run_id: string
  employee_id: string
  month: string
  paid: string
  settled: string
  gross: string
  sgk_base: string
  sgk_employee: string
  unemployment_employee: string
  sgk_employer: string
  unemployment_employer: string
}

export const RETRO_RUN = 'payroll.retro-run'
export const RetroRunSequence = { code: RETRO_RUN, pattern: 'FB-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'Fark bordrosu' } as const
const READ = { permission: 'payroll.retro-run.read' } as const
const MANAGE = { permission: 'payroll.retro-run.manage' } as const
const APPROVE = { permission: 'payroll.retro-run.approve' } as const
const AMOUNT = /^\d{1,13}([.,]\d{1,2})?$/
const PERCENT = /^\d{1,3}([.,]\d{1,2})?$/

const text = (m: Money) => m.toDecimalString()
const invalid = (path: string, message: string) => new ValidationError('Geçersiz girdi', [{ path, message }])

const toDto = (r: RetroRunRow, period: PeriodRow | undefined): RetroRunDto => ({
  id: r.id,
  number: r.number,
  fromMonth: r.from_month,
  toMonth: r.to_month,
  reason: r.reason,
  status: r.status,
  periodId: r.period_id,
  periodMonth: period?.month ?? '',
  periodStatus: period?.status ?? '',
  skipped: r.skipped,
  grossTotal: r.gross_total,
  version: r.version,
  createdAt: r.created_at,
})

/** Döneme bağlı onaylı farkların personel toplamları */
export async function periodRetro(t: PayrollTables, periodId: string): Promise<ReadonlyMap<string, readonly Retro[]>> {
  const out = new Map<string, Retro[]>()
  for (const run of await t.retroRuns.find({ period_id: periodId }, { orderBy: [['number', 'asc']] })) {
    const lines = await t.retroLines.find({ run_id: run.id })
    for (const employeeId of new Set(lines.map((l) => l.employee_id))) {
      const own = lines.filter((l) => l.employee_id === employeeId)
      const total = (key: 'gross' | 'sgk_base' | 'sgk_employee' | 'unemployment_employee' | 'sgk_employer' | 'unemployment_employer') => sum(own.map((l) => tl(l[key])))
      const gross = total('gross')
      if (gross.isZero()) continue
      const row: Retro = { id: run.id, number: run.number, gross, sgkBase: total('sgk_base'), sgkEmployee: total('sgk_employee'), unemploymentEmployee: total('unemployment_employee'), sgkEmployer: total('sgk_employer'), unemploymentEmployer: total('unemployment_employer') }
      out.set(employeeId, [...(out.get(employeeId) ?? []), row])
    }
  }
  return out
}

/** Ayı kapsayan onaylı fark bordroları; o ayın bordrosu değişirse fark geçersiz kalır. */
export const retroRunsOver = async (t: PayrollTables, month: string): Promise<string[]> =>
  (await t.retroRuns.find({ status: 'approved' })).filter((r) => r.from_month <= month && r.to_month >= month).map((r) => r.number)

async function detail(deps: PayrollDeps, id: string): Promise<RetroRunDetailDto> {
  const row = await deps.t.retroRuns.findOne({ id })
  if (!row) throw new NotFoundError('Fark bordrosu bulunamadı.')
  const [people, lines, period] = await Promise.all([
    deps.t.retroPeople.find({ run_id: id }, { orderBy: [['employee_no', 'asc']] }),
    deps.t.retroLines.find({ run_id: id }, { orderBy: [['month', 'asc']] }),
    row.period_id ? deps.t.periods.findOne({ id: row.period_id }) : undefined,
  ])
  return {
    ...toDto(row, period),
    people: people.map((p) => {
      const own = lines.filter((l) => l.employee_id === p.employee_id)
      return {
        employeeId: p.employee_id,
        employeeNo: p.employee_no,
        employeeName: p.employee_name,
        oldWage: p.old_wage,
        newWage: p.new_wage,
        gross: text(sum(own.map((l) => tl(l.gross)))),
        lines: own.map((l) => ({
          month: l.month,
          paid: l.paid,
          settled: l.settled,
          gross: l.gross,
          sgkBase: l.sgk_base,
          sgkEmployee: l.sgk_employee,
          unemploymentEmployee: l.unemployment_employee,
          sgkEmployer: l.sgk_employer,
          unemploymentEmployer: l.unemployment_employer,
        })),
      }
    }),
  }
}

/** Aralığın bordroları, ücret tanımları ve yasal değerleri */
async function source(deps: PayrollDeps, from: string, to: string) {
  const { t } = deps
  const [slips, contracts, settings, legal] = await Promise.all([
    t.slips.select({ where: { month: { from, before: `${to}~` } }, orderBy: [['month', 'asc']] }),
    t.contracts.find(),
    loadSettings(t.settings),
    legalReader(t),
  ])
  const byId = new Map(contracts.map((c) => [c.id, c]))
  const contractOf = (s: SlipRow): ContractRow => byId.get(s.contract_id)!
  return { slips, contractOf, wageOf: (s: SlipRow) => monthlyWage(contractOf(s), legal(monthStart(s.month)), settings.monthlyHours), legalOf: (month: string) => legal(monthStart(month)) }
}
type Source = Awaited<ReturnType<typeof source>>

/** Farkı hesaplanamayan personelin nedeni */
function obstacle(x: Source, slips: readonly SlipRow[]): string | undefined {
  const contracts = slips.map(x.contractOf)
  if (contracts.some((c) => c.is_minimum_wage)) return 'asgari ücretli'
  if (contracts.some((c) => c.wage_type === 'net')) return 'net ücretli'
  return undefined
}

const byId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}
const versioned = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  r.done()
  return { id, version }
}

export function retroRunQueryHandlers(deps: PayrollDeps) {
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<RetroRunDto>> = {
    query: PageRetroRuns,
    access: READ,
    async handle(input, ctx) {
      const found = await tablePage<RetroRunRow>(
        deps.t.retroRuns,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RETRO_RUN) } }], open: [{ status: 'draft' }] }, orderBy: [['number', 'desc']] },
        readPageRequest(new InputReader(input)),
        { number: 'number', reason: 'reason', fromMonth: 'from_month' }
      )
      const periods = new Map((await deps.t.periods.find()).map((p) => [p.id, p]))
      return { ...found, rows: found.rows.map((r) => toDto(r, r.period_id ? periods.get(r.period_id) : undefined)) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, RetroRunDetailDto> = { query: GetRetroRun, access: READ, validate: byId, handle: ({ id }) => detail(deps, id) }
  return [page, get]
}

export function retroRunCommandHandlers(deps: PayrollDeps) {
  const { t } = deps
  const lock = async (id: string, status: RetroRunRow['status'] = 'draft') => {
    const row = await t.retroRuns.lockForUpdate({ id })
    if (!row) throw new NotFoundError('Fark bordrosu bulunamadı.')
    if (row.status !== status) throw new ConflictError(status === 'draft' ? 'Fark bordrosu onaylanmış; değiştirmek için önce onayı geri alın.' : 'Fark bordrosu onaylanmamış.')
    return row
  }
  const lastPosted = async () => (await t.periods.find({ status: 'posted' }, { orderBy: [['month', 'desc']], limit: 1 }))[0]?.month
  async function save(ctx: HandlerContext, row: RetroRunRow, version: number, patch: Partial<RetroRunRow>) {
    await t.retroRuns.updateVersioned({ id: row.id }, version, { ...patch, updated_at: ctx.now().toISOString() })
    ctx.audit.resource(RETRO_RUN, row.id)
    return detail(deps, row.id)
  }

  /** Bütün ayların farkını yeniden yazar; son ay, son kesinleşmiş bordrodur. */
  async function calculate(ctx: HandlerContext, run: RetroRunRow): Promise<Partial<RetroRunRow>> {
    const to = await lastPosted()
    if (!to || to < run.from_month) throw new ValidationError(`${run.from_month} ayından bu yana kesinleşmiş bordro yok.`)
    const x = await source(deps, run.from_month, to)
    const [people, earlier, exits] = await Promise.all([
      t.retroPeople.find({ run_id: run.id }),
      t.retroRuns.find({ status: 'approved' }),
      t.terminations.select({ where: { status: 'approved', last_day: { from: run.from_month, before: `${to}~` } } }),
    ])
    const settled = earlier.length ? await t.retroLines.select({ where: { run_id: { in: earlier.map((r) => r.id) }, month: { from: run.from_month, before: `${to}~` } } }) : []
    await t.retroLines.delete({ run_id: run.id })
    let total = ZERO
    for (const p of people) {
      const slips = x.slips.filter((s) => s.employee_id === p.employee_id)
      const reason = obstacle(x, slips)
      if (reason) throw new ValidationError(`${p.employee_name} bu aylarda ${reason}; farkı hesaplanamaz, listeden çıkarın.`)
      for (const slip of slips) {
        const wageLines = (await t.slipLines.find({ slip_id: slip.id, kind: 'earning' })).filter((l) => WAGE_LINES.includes(l.code))
        const before = settled.filter((l) => l.employee_id === p.employee_id && l.month === slip.month)
        const left = exits.filter((e) => e.employee_id === p.employee_id && e.last_day.startsWith(slip.month))
        const paid = sum(wageLines.map((l) => tl(l.amount)))
        const given = sum(before.map((l) => tl(l.gross)))
        const r: RetroMonth = retroMonth(x.legalOf(slip.month), {
          oldWage: x.wageOf(slip),
          newWage: tl(p.new_wage),
          paid,
          settled: given,
          days: slip.days,
          status: slip.sgk_status as SgkStatus,
          sgkUsed: sum([tl(slip.sgk_base), ...left.map((e) => tl(e.sgk_base)), ...before.map((l) => tl(l.sgk_base))]),
        })
        total = total.add(r.gross)
        await t.retroLines.insert({
          id: ctx.newId(),
          company_id: ctx.companyId!,
          run_id: run.id,
          employee_id: p.employee_id,
          month: slip.month,
          paid: text(paid),
          settled: text(given),
          gross: text(r.gross),
          sgk_base: text(r.sgkBase),
          sgk_employee: text(r.sgkEmployee),
          unemployment_employee: text(r.unemploymentEmployee),
          sgk_employer: text(r.sgkEmployer),
          unemployment_employer: text(r.unemploymentEmployer),
        })
      }
    }
    return { to_month: to, gross_total: text(total) }
  }

  const create: CommandHandlerRegistration<{ fromMonth: string; percent: string; reason: string }, RetroRunDetailDto> = {
    command: CreateRetroRun,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const fromMonth = r.text('fromMonth', { required: true, pattern: MONTH, patternMessage: 'YYYY-AA' }) ?? ''
      const percent = r.text('percent', { required: true, pattern: PERCENT, patternMessage: 'en çok 2 ondalıklı pozitif sayı' })?.replace(',', '.') ?? '0'
      const reason = r.text('reason', { required: true, max: 300 }) ?? ''
      r.done()
      return { fromMonth, percent, reason }
    },
    async handle(input, ctx) {
      await requireAllPeople(ctx)
      const to = await lastPosted()
      if (!to || to < input.fromMonth) throw invalid('fromMonth', 'bu aydan bu yana kesinleşmiş bordro yok; artışı doğrudan ücret tanımına girin')
      const x = await source(deps, input.fromMonth, to)
      const next = nextMonth(to)
      const current = new Set((await monthPeople(deps, next)).map((p) => p.employeeId))
      const now = ctx.now().toISOString()
      const row: RetroRunRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(RetroRunSequence.code),
        from_month: input.fromMonth,
        to_month: to,
        reason: input.reason,
        status: 'draft',
        period_id: null,
        skipped: '',
        gross_total: '0.00',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await t.retroRuns.insert(row)
      const skipped: string[] = []
      for (const id of new Set(x.slips.map((s) => s.employee_id))) {
        const slips = x.slips.filter((s) => s.employee_id === id)
        const last = slips.at(-1)!
        const reason = current.has(id) ? obstacle(x, slips) : 'ayrılmış'
        if (reason) {
          skipped.push(`${last.employee_name} (${reason})`)
          continue
        }
        const wage = x.wageOf(slips[0]!)
        const raise = rate(input.percent, 100)
        await t.retroPeople.insert({
          id: ctx.newId(),
          company_id: row.company_id,
          run_id: row.id,
          employee_id: id,
          employee_no: last.employee_no,
          employee_name: last.employee_name,
          old_wage: text(wage),
          new_wage: text(max(wage.multiply(ratio(raise.numerator + raise.denominator, raise.denominator)), wage)),
        })
      }
      return save(ctx, row, 1, { ...(await calculate(ctx, row)), skipped: skipped.join(', ') })
    },
  }

  type Update = { id: string; version: number; reason: string; wages: ReadonlyArray<{ readonly employeeId: string; readonly newWage: string }> }
  const update: CommandHandlerRegistration<Update, RetroRunDetailDto> = {
    command: UpdateRetroRun,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const reason = r.text('reason', { required: true, max: 300 }) ?? ''
      const raw = (input as { wages?: unknown } | null)?.wages
      const wages = (Array.isArray(raw) ? raw : []).map((item) => {
        const w = new InputReader(item)
        const employeeId = w.text('employeeId', { required: true, pattern: ID }) ?? ''
        const newWage = w.text('newWage', { required: true, pattern: AMOUNT, patternMessage: 'en çok 2 ondalıklı pozitif sayı' })?.replace(',', '.') ?? ''
        r.absorb(`wages.${employeeId}`, w)
        return { employeeId, newWage }
      })
      r.done()
      return { id, version, reason, wages }
    },
    async handle(input, ctx) {
      const row = await lock(input.id)
      const people = new Map((await t.retroPeople.find({ run_id: row.id })).map((p) => [p.employee_id, p]))
      const issues = input.wages.flatMap((w): InputIssue[] => {
        const p = people.get(w.employeeId)
        if (!p) return [{ path: `wages.${w.employeeId}.newWage`, message: 'listede olmayan personel' }]
        return tl(w.newWage).compare(tl(p.old_wage)) < 0 ? [{ path: `wages.${w.employeeId}.newWage`, message: 'eski ücretten az olamaz' }] : []
      })
      if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
      for (const w of input.wages) await t.retroPeople.update({ run_id: row.id, employee_id: w.employeeId }, { new_wage: text(tl(w.newWage)) })
      return save(ctx, row, input.version, { reason: input.reason, ...(await calculate(ctx, row)) })
    },
  }

  const removePerson: CommandHandlerRegistration<{ id: string; employeeId: string }, RetroRunDetailDto> = {
    command: RemoveRetroPerson,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const employeeId = r.text('employeeId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id, employeeId }
    },
    async handle(input, ctx) {
      const row = await lock(input.id)
      await t.retroPeople.delete({ run_id: row.id, employee_id: input.employeeId })
      return save(ctx, row, row.version, await calculate(ctx, row))
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteRetroRun,
    access: MANAGE,
    validate: byId,
    async handle({ id }, ctx) {
      const row = await lock(id)
      await t.retroLines.delete({ run_id: id })
      await t.retroPeople.delete({ run_id: id })
      await t.retroRuns.delete({ id })
      ctx.audit.resource(RETRO_RUN, id, { number: { before: row.number } })
    },
  }

  const approve: CommandHandlerRegistration<{ id: string; version: number }, RetroRunDetailDto> = {
    command: ApproveRetroRun,
    access: APPROVE,
    validate: versioned,
    async handle(input, ctx) {
      const row = await lock(input.id)
      await requireAllPeople(ctx)
      const values = await calculate(ctx, row)
      if (tl(values.gross_total).isZero()) throw new ValidationError('Ödenecek fark yok; yeni ücretleri yazın.')
      const [period] = await t.periods.find({ status: 'open' }, { orderBy: [['month', 'asc']], limit: 1 })
      if (!period || period.month !== nextMonth(values.to_month!)) throw new ValidationError(`Fark ${nextMonth(values.to_month!)} bordrosunda ödenir; önce o dönemi açın ya da girişlere geri alın.`)
      const working = new Set((await monthPeople(deps, period.month)).map((p) => p.employeeId))
      const gone = (await t.retroPeople.find({ run_id: row.id })).filter((p) => !working.has(p.employee_id))
      if (gone.length) throw new ValidationError(`${period.month} ayında çalışmayan personel var: ${gone.map((p) => p.employee_name).join(', ')}. Listeden çıkarın; farkını çıkış hesabında ödeyin.`)
      return save(ctx, row, input.version, { ...values, status: 'approved', period_id: period.id })
    },
  }

  const reopen: CommandHandlerRegistration<{ id: string; version: number }, RetroRunDetailDto> = {
    command: ReopenRetroRun,
    access: APPROVE,
    validate: versioned,
    async handle(input, ctx) {
      const row = await lock(input.id, 'approved')
      const period = await t.periods.lockForUpdate({ id: row.period_id! })
      if (period && period.status !== 'open') throw new ConflictError(`Fark ${period.month} bordrosunda hesaplanmış; önce o dönemi girişlere geri alın.`)
      return save(ctx, row, input.version, { status: 'draft', period_id: null })
    },
  }
  return [create, update, removePerson, remove, approve, reopen]
}

const nextMonth = (month: string): string => addMonths(monthStart(month), 1).slice(0, 7)
