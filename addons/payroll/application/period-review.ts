/** Hesaplanan ayın geçen ayla karşılaştırılması (ADR-0085): kimin ödemesi neden değişti, hangisine bakılmalı. */
import { NotFoundError, __, amountText } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetPeriodReview, type PeriodReviewDto, type PeriodReviewRowDto } from '../contracts/index.ts'
import { sum, tl, ZERO } from '../domain/legal.ts'
import { changesBetween, isNotable, previousMonth, type Change, type ReviewSlip } from '../domain/monthly-work.ts'
import type { PayrollDeps } from './deps.ts'
import type { PeriodRow } from './period.ts'
import type { SlipRow } from './slip.ts'

function changeText(c: Change): string {
  switch (c.kind) {
    case 'started':
      return __('Geçen ay bordrosu yok')
    case 'ended':
      return __('İşten ayrıldı')
    case 'absent':
      return __('Bu ay bordrosu yok')
    case 'wage':
      return __('Ücreti değişti')
    case 'tax-up':
      return __('Gelir vergisi oranı arttı')
    case 'tax-down':
      return __('Gelir vergisi oranı düştü')
    case 'days':
      return __('Ücret günü {from} yerine {to}', { from: c.from, to: c.to })
    case 'line': {
      const name = c.deduction ? __('{name} kesintisi', { name: c.name }) : c.name
      return c.from.isZero() ? `${name} ${amountText(c.to.toDecimalString())}` : c.to.isZero() ? __('{name} bu ay yok', { name }) : __('{name} {from} yerine {to}', { name, from: amountText(c.from.toDecimalString()), to: amountText(c.to.toDecimalString()) })
    }
  }
}

async function load({ t }: PayrollDeps, slips: readonly SlipRow[]): Promise<Map<string, { row: SlipRow; view: ReviewSlip }>> {
  const out = new Map<string, { row: SlipRow; view: ReviewSlip }>()
  for (const row of slips) {
    const lines = (await t.slipLines.find({ slip_id: row.id }, { orderBy: [['sequence', 'asc']] })).map((l) => ({ kind: l.kind as 'earning' | 'deduction', code: l.code, name: l.name, amount: tl(l.amount) }))
    out.set(row.employee_id, { row, view: { payable: tl(row.payable), days: row.days, startedOn: row.started_on, endedOn: row.ended_on, taxBase: tl(row.gv_base), tax: tl(row.gv), lines } })
  }
  return out
}

export async function reviewPeriod(deps: PayrollDeps, period: PeriodRow): Promise<PeriodReviewDto> {
  const { t } = deps
  const before = await t.periods.findOne({ month: previousMonth(period.month) })
  const find = (p: PeriodRow) => t.slips.find({ period_id: p.id }, { orderBy: [['employee_no', 'asc']] })
  const [current, previous] = [await find(period), before ? await find(before) : []]
  const [now, old] = await Promise.all([load(deps, current), load(deps, previous)])
  const rows = [...new Set([...now.keys(), ...old.keys()])].map((id): PeriodReviewRowDto => {
    const [a, b] = [old.get(id), now.get(id)]
    const changes = previous.length ? changesBetween(a?.view, b?.view) : []
    const [from, to] = [a?.view.payable ?? ZERO, b?.view.payable ?? ZERO]
    const row = (b ?? a)!.row
    const gone = a?.view.endedOn && !b
    return {
      slipId: b?.row.id ?? '',
      employeeNo: row.employee_no,
      employeeName: row.employee_name,
      previousGross: a?.row.gross ?? null,
      gross: b?.row.gross ?? null,
      previousPayable: a?.row.payable ?? null,
      payable: b?.row.payable ?? null,
      difference: to.subtract(from).toDecimalString(),
      reasons: changes.map(changeText),
      needsLook: (!!b && to.isZero()) || (!b && !gone) || (!!a && !!b && isNotable(from, to) && !changes.length),
    }
  })
  const total = (slips: readonly SlipRow[], key: 'gross' | 'payable' | 'employer_cost') => sum(slips.map((s) => tl(s[key]))).toDecimalString()
  const size = (r: PeriodReviewRowDto): number => Math.abs(tl(r.difference).amount)
  return {
    month: period.month,
    previousMonth: previous.length ? before!.month : '',
    totals: [
      { key: 'people', previous: String(previous.length), current: String(current.length) },
      { key: 'gross', previous: total(previous, 'gross'), current: total(current, 'gross') },
      { key: 'payable', previous: total(previous, 'payable'), current: total(current, 'payable') },
      { key: 'cost', previous: total(previous, 'employer_cost'), current: total(current, 'employer_cost') },
    ],
    rows: rows.sort((a, b) => Number(b.needsLook) - Number(a.needsLook) || size(b) - size(a) || a.employeeNo.localeCompare(b.employeeNo, 'tr')),
  }
}

export const periodReviewHandler = (deps: PayrollDeps): QueryHandlerRegistration<{ periodId: string }, PeriodReviewDto> => ({
  query: GetPeriodReview,
  access: { permission: 'payroll.period.read' },
  validate(input) {
    const r = new InputReader(input)
    const periodId = r.text('periodId', { required: true, pattern: ID }) ?? ''
    r.done()
    return { periodId }
  },
  async handle({ periodId }) {
    const period = await deps.t.periods.findOne({ id: periodId })
    if (!period) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
    return reviewPeriod(deps, period)
  },
})
