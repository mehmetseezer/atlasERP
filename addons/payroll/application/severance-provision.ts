/**
 * Kıdem tazminatı karşılığı (ADR-0043): ay sonunda herkes ayrılsa ödenecek kıdem hesaplanır, önceki karşılığa göre
 * farkı muhasebeye gider. Taslak → kesinleşti; yalnızca son kesinleşen geri alınır.
 */
import { ConflictError, NotFoundError, ValidationError, type Money } from '@atlas/kernel'
import { ID, InputReader, readPageRequest, tablePage, type CommandHandlerRegistration, type HandlerContext, type PageRequest, type PageResult, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CanPostPayrollOnDate,
  CreateSeveranceProvision,
  DeleteSeveranceProvision,
  GetSeveranceProvision,
  PageSeveranceProvisions,
  PostSeveranceProvision,
  ReverseSeveranceProvision,
  SeveranceProvisionPostedV1,
  SeveranceProvisionReversedV1,
  UpdateSeveranceProvision,
  type SeveranceProvisionDetailDto,
  type SeveranceProvisionDto,
  type SeveranceProvisionInput,
} from '../contracts/index.ts'
import { MONTH, monthEnd } from '../domain/calendar.ts'
import { tl, ZERO, type ParameterCode } from '../domain/legal.ts'
import { centerChanges, provisionOf } from '../domain/severance-provision.ts'
import { seniority, severancePay } from '../domain/termination.ts'
import type { Ctx, PayrollDeps, Person } from './deps.ts'
import { legalReader, missingText } from './legal-values.ts'
import { grossWage } from './termination-calc.ts'
import { monthPeople, requireAllPeople } from './timesheet-fill.ts'
import { contractAt } from './year-base.ts'

export type SeveranceProvisionRow = {
  id: string
  company_id: string
  number: string
  month: string
  leaver_rate: string
  notes: string
  status: 'draft' | 'posted'
  previous_id: string | null
  total: string
  previous_total: string
  reverse_reason: string
  version: number
  created_at: string
  updated_at: string
}
export type SeveranceProvisionLineRow = {
  id: string
  company_id: string
  provision_id: string
  employee_id: string
  employee_no: string
  employee_name: string
  cost_center: string
  hired_on: string
  years: number
  days: number
  wage: string
  liability: string
  provision: string
}

export const SEVERANCE_PROVISION = 'payroll.severance-provision'
export const SeveranceProvisionSequence = { code: SEVERANCE_PROVISION, pattern: 'KK-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'Kıdem karşılığı' } as const
const READ = { permission: 'payroll.severance-provision.read' } as const
const MANAGE = { permission: 'payroll.severance-provision.manage' } as const
const POST = { permission: 'payroll.severance-provision.post' } as const
/** 0 ile 100 arası, en çok 2 ondalık */
const PERCENT = /^(100|\d{1,2}([.,]\d{1,2})?)$/

export interface SeveranceBasis {
  readonly person: Person
  readonly hiredOn: string
  readonly seniority: ReturnType<typeof seniority>
  readonly wage: Money
  /** Ay sonunda ayrılsa ödenecek kıdem; bir yılını doldurmayanda sıfır */
  readonly liability: Money
}
/** Ay sonunda çalışanların kıdem yükü, çıplak brüt ücretle. `skipped`: brüt ücreti bulunamayanlar. */
export async function severanceBasis(deps: PayrollDeps, ctx: Ctx, month: string, more: readonly ParameterCode[] = []) {
  await requireAllPeople(ctx)
  const date = monthEnd(month)
  const legal = (await legalReader(deps.t))(date)
  const missing = missingText(legal, ['kidem_tavani', 'asgari_ucret_brut', ...more])
  if (missing.length) throw new ValidationError(missing.join(' '))
  const contracts = await deps.t.contracts.find()
  const people: SeveranceBasis[] = []
  const skipped: string[] = []
  for (const person of await monthPeople(deps, month)) {
    const current = person.employments.at(-1)!
    if (current.endDate && current.endDate <= date) continue
    const contract = contractAt(contracts, person.employeeId, date)
    const wage = contract && (await grossWage(deps, { employee_id: person.employeeId, monthly_wage: null }, contract, legal).catch((error: unknown) => {
      if (error instanceof ValidationError) return undefined
      throw error
    }))
    if (!wage) {
      skipped.push(person.name)
      continue
    }
    const s = seniority(current.startDate, date)
    people.push({ person, hiredOn: current.startDate, seniority: s, wage, liability: s.years ? severancePay(legal, s, wage) : ZERO })
  }
  return { legal, date, people, skipped }
}

const text = (m: Money) => m.toDecimalString()
const toDto = (r: SeveranceProvisionRow): SeveranceProvisionDto => ({
  id: r.id,
  number: r.number,
  month: r.month,
  leaverRate: r.leaver_rate,
  notes: r.notes,
  status: r.status,
  total: r.total,
  previousTotal: r.previous_total,
  change: text(tl(r.total).subtract(tl(r.previous_total))),
  reverseReason: r.reverse_reason,
  version: r.version,
  createdAt: r.created_at,
})
const linesOf = (deps: PayrollDeps, id: string | null) => (id ? deps.t.severanceProvisionLines.find({ provision_id: id }, { orderBy: [['employee_no', 'asc']] }) : Promise.resolve([]))
const changesOf = (previous: readonly SeveranceProvisionLineRow[], next: readonly SeveranceProvisionLineRow[]) => {
  const amounts = (rows: readonly SeveranceProvisionLineRow[]) => rows.map((r) => ({ costCenter: r.cost_center, provision: r.provision }))
  return centerChanges(amounts(previous), amounts(next)).map((c) => ({ costCenter: c.costCenter, change: text(c.change) }))
}

async function detail(deps: PayrollDeps, id: string): Promise<SeveranceProvisionDetailDto> {
  const row = await deps.t.severanceProvisions.findOne({ id })
  if (!row) throw new NotFoundError('Kıdem karşılığı bulunamadı.')
  const [lines, previous] = await Promise.all([linesOf(deps, row.id), linesOf(deps, row.previous_id)])
  return {
    ...toDto(row),
    lines: lines.map((l) => ({
      employeeId: l.employee_id,
      employeeNo: l.employee_no,
      employeeName: l.employee_name,
      costCenter: l.cost_center,
      hiredOn: l.hired_on,
      years: l.years,
      days: l.days,
      wage: l.wage,
      liability: l.liability,
      provision: l.provision,
    })),
    changes: changesOf(previous, lines),
  }
}

const byId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}
const readValues = (r: InputReader): SeveranceProvisionInput => {
  const leaverRate = r.text('leaverRate', { pattern: PERCENT, patternMessage: '0 ile 100 arası, en çok 2 ondalık' })?.replace(',', '.')
  const notes = r.text('notes', { max: 1000 })
  return { ...(leaverRate ? { leaverRate } : {}), ...(notes ? { notes } : {}) }
}

export function severanceProvisionQueryHandlers(deps: PayrollDeps) {
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<SeveranceProvisionDto>> = {
    query: PageSeveranceProvisions,
    access: READ,
    async handle(input, ctx) {
      const found = await tablePage<SeveranceProvisionRow>(
        deps.t.severanceProvisions,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(SEVERANCE_PROVISION) } }], open: [{ status: 'draft' }] }, orderBy: [['month', 'desc']] },
        readPageRequest(new InputReader(input)),
        { number: 'number', month: 'month' }
      )
      return { ...found, rows: found.rows.map(toDto) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, SeveranceProvisionDetailDto> = { query: GetSeveranceProvision, access: READ, validate: byId, handle: ({ id }) => detail(deps, id) }
  return [page, get]
}

export function severanceProvisionCommandHandlers(deps: PayrollDeps) {
  const { t } = deps
  const lock = async (id: string, status: SeveranceProvisionRow['status']) => {
    const row = await t.severanceProvisions.lockForUpdate({ id })
    if (!row) throw new NotFoundError('Kıdem karşılığı bulunamadı.')
    if (row.status !== status) throw new ConflictError(status === 'draft' ? 'Karşılık kesinleşmiş; değiştirmek için önce geri alın.' : 'Karşılık kesinleşmemiş.')
    return row
  }
  const lastPosted = async () => (await t.severanceProvisions.find({ status: 'posted' }, { orderBy: [['month', 'desc']], limit: 1 }))[0]
  const requireLater = (month: string, last: SeveranceProvisionRow | undefined) => {
    if (last && last.month >= month) throw new ValidationError('Geçersiz girdi', [{ path: 'month', message: `${last.month} karşılığı kesinleşmiş; daha sonraki bir ay seçin` }])
  }

  /** Satırları güncel personel, ücret ve tavanla yeniden yazar. */
  async function calculate(ctx: HandlerContext, id: string, month: string, leaverRate: string) {
    const last = await lastPosted()
    requireLater(month, last)
    const { people, skipped } = await severanceBasis(deps, ctx, month)
    if (skipped.length) throw new ValidationError(`Brüt ücreti bulunamayan personel var: ${skipped.join(', ')}. Ücret tanımını girin ya da ilk bordrosunu hesaplayın.`)
    await t.severanceProvisionLines.delete({ provision_id: id })
    let total = ZERO
    for (const p of people) {
      const provision = provisionOf(p.liability, leaverRate)
      total = total.add(provision)
      await t.severanceProvisionLines.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        provision_id: id,
        employee_id: p.person.employeeId,
        employee_no: p.person.number,
        employee_name: p.person.name,
        cost_center: p.person.costCenter,
        hired_on: p.hiredOn,
        years: p.seniority.years,
        days: p.seniority.days,
        wage: text(p.wage),
        liability: text(p.liability),
        provision: text(provision),
      })
    }
    return { previous_id: last?.id ?? null, previous_total: last?.total ?? '0.00', total: text(total) }
  }
  async function save(ctx: HandlerContext, row: SeveranceProvisionRow, version: number, patch: Partial<SeveranceProvisionRow>) {
    await t.severanceProvisions.updateVersioned({ id: row.id }, version, { ...patch, updated_at: ctx.now().toISOString() })
    ctx.audit.resource(SEVERANCE_PROVISION, row.id)
    return detail(deps, row.id)
  }

  const create: CommandHandlerRegistration<SeveranceProvisionInput & { month: string }, SeveranceProvisionDetailDto> = {
    command: CreateSeveranceProvision,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const month = r.text('month', { required: true, pattern: MONTH, patternMessage: 'YYYY-AA' }) ?? ''
      const values = readValues(r)
      r.done()
      return { month, ...values }
    },
    async handle(input, ctx) {
      if (await t.severanceProvisions.count({ month: input.month })) throw new ValidationError('Geçersiz girdi', [{ path: 'month', message: 'bu ayın karşılığı var' }])
      const now = ctx.now().toISOString()
      const row: SeveranceProvisionRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(SeveranceProvisionSequence.code),
        month: input.month,
        leaver_rate: input.leaverRate ?? '0',
        notes: input.notes ?? '',
        status: 'draft',
        previous_id: null,
        total: '0.00',
        previous_total: '0.00',
        reverse_reason: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await t.severanceProvisions.insert(row)
      return save(ctx, row, 1, await calculate(ctx, row.id, row.month, row.leaver_rate))
    },
  }

  const update: CommandHandlerRegistration<SeveranceProvisionInput & { id: string; version: number }, SeveranceProvisionDetailDto> = {
    command: UpdateSeveranceProvision,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const values = readValues(r)
      r.done()
      return { id, version, ...values }
    },
    async handle(input, ctx) {
      const row = await lock(input.id, 'draft')
      const leaverRate = input.leaverRate ?? '0'
      return save(ctx, row, input.version, { leaver_rate: leaverRate, notes: input.notes ?? '', ...(await calculate(ctx, row.id, row.month, leaverRate)) })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteSeveranceProvision,
    access: MANAGE,
    validate: byId,
    async handle({ id }, ctx) {
      const row = await lock(id, 'draft')
      // Sonraki ayın taslağı bu karşılığa bağlı olabilir; kesinleşirken yeniden bağlanır.
      await t.severanceProvisions.update({ previous_id: id }, { previous_id: null })
      await t.severanceProvisionLines.delete({ provision_id: id })
      await t.severanceProvisions.delete({ id })
      ctx.audit.resource(SEVERANCE_PROVISION, id, { number: { before: row.number } })
    },
  }

  const post: CommandHandlerRegistration<{ id: string; version: number }, SeveranceProvisionDetailDto> = {
    command: PostSeveranceProvision,
    access: POST,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const row = await lock(input.id, 'draft')
      const date = monthEnd(row.month)
      await ctx.extensions.require(CanPostPayrollOnDate, { date })
      const saved = await save(ctx, row, input.version, { ...(await calculate(ctx, row.id, row.month, row.leaver_rate)), status: 'posted', reverse_reason: '' })
      if (saved.changes.length) ctx.publish(SeveranceProvisionPostedV1, { provisionId: row.id, number: row.number, month: row.month, date, costCenters: saved.changes })
      return saved
    },
  }

  const reverse: CommandHandlerRegistration<{ id: string; version: number; reason: string }, SeveranceProvisionDetailDto> = {
    command: ReverseSeveranceProvision,
    access: POST,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const reason = r.text('reason', { required: true, max: 300 }) ?? ''
      r.done()
      return { id, version, reason }
    },
    async handle(input, ctx) {
      const row = await lock(input.id, 'posted')
      const last = await lastPosted()
      if (last?.id !== row.id) throw new ConflictError(`Sonraki karşılık (${last!.month}) bu tutara göre hesaplanmış; önce onu geri alın.`)
      const date = monthEnd(row.month)
      await ctx.extensions.require(CanPostPayrollOnDate, { date })
      const { changes } = await detail(deps, row.id)
      if (changes.length) ctx.publish(SeveranceProvisionReversedV1, { provisionId: row.id, number: row.number, date, reason: input.reason })
      return save(ctx, row, input.version, { status: 'draft', reverse_reason: input.reason })
    },
  }
  return [create, update, remove, post, reverse]
}
