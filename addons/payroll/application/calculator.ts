/** Ücret hesaplayıcı (ADR-0085): kayıt açmadan brüt, net ve işveren maliyeti; yıl sonuna kadar ay ay. */
import { ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { SimulateWage, type WageSimulationInput, type WageSimulationRowDto } from '../contracts/index.ts'
import { MONTH, monthStart } from '../domain/calendar.ts'
import { sum, tl, ZERO } from '../domain/legal.ts'
import { calculateSlip, minimumTaxBase, MONTH_DAYS, requiredParameters } from '../domain/slip.ts'
import type { PayrollDeps } from './deps.ts'
import { legalReader, missingText } from './legal-values.ts'
import { loadSettings } from './settings.ts'

const AMOUNT = /^\d{1,13}([.,]\d{1,2})?$/
const monthsOf = (year: string) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)

export const simulateWageHandler = (deps: PayrollDeps): QueryHandlerRegistration<WageSimulationInput, readonly WageSimulationRowDto[]> => ({
  query: SimulateWage,
  access: { permission: 'payroll.contract.read' },
  validate(raw) {
    const r = new InputReader(raw)
    const amount = (key: string, required = false) => r.text(key, { required, max: 20, pattern: AMOUNT, patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar') })?.replace(',', '.') || undefined
    const choice = (key: string, pattern: RegExp, required = false) => r.text(key, { required, pattern, patternMessage: __('listeden bir değer seçin') }) || undefined
    const incentiveId = r.text('incentiveId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
    const disabilityDegree = choice('disabilityDegree', /^[123]$/) as WageSimulationInput['disabilityDegree']
    const openingTaxBase = amount('openingTaxBase')
    const value = {
      month: r.text('month', { required: true, pattern: MONTH, patternMessage: __('YYYY-AA biçiminde olmalı') }) ?? '',
      wageType: choice('wageType', /^(gross|net)$/, true) as WageSimulationInput['wageType'],
      amount: amount('amount', true) ?? '0',
      sgkStatus: choice('sgkStatus', /^(normal|retired|trainee)$/, true) as WageSimulationInput['sgkStatus'],
      ...(incentiveId ? { incentiveId } : {}),
      ...(disabilityDegree ? { disabilityDegree } : {}),
      ...(openingTaxBase ? { openingTaxBase } : {}),
    }
    r.done()
    return value
  },
  async handle(x) {
    const read = await legalReader(deps.t)
    const { monthlyHours } = await loadSettings(deps.t.settings)
    const found = x.incentiveId && x.sgkStatus === 'normal' ? await deps.t.incentives.findOne({ id: x.incentiveId }) : undefined
    const codes = requiredParameters({ status: x.sgkStatus, disability: x.disabilityDegree ?? null, meal: false, insurance: false, overtime: false, excess: false, execution: false })
    let prior = tl(x.openingTaxBase)
    const year = monthsOf(x.month.slice(0, 4))
    const legals = year.map((m) => read(monthStart(m)))
    const missing = new Set(legals.flatMap((l) => missingText(l, l.date >= monthStart(x.month) ? codes : ['asgari_ucret_brut', 'sgk_isci_orani', 'issizlik_isci'])))
    if (missing.size) throw new ValidationError([...missing].join(' '), [])
    const out: WageSimulationRowDto[] = []
    for (const [i, month] of year.entries()) {
      if (month < x.month) continue
      const legal = legals[i]!
      const from = monthStart(month)
      const incentive = found && found.is_active === 1 && found.valid_from <= from && (!found.valid_to || found.valid_to >= from) ? { method: found.method as 'points' | 'share', rate: found.rate, base: found.base as 'actual' | 'minimum' } : null
      const s = calculateSlip(legal, {
        days: MONTH_DAYS,
        workedDays: 0,
        status: x.sgkStatus,
        sgkUsed: ZERO,
        disability: x.disabilityDegree ?? null,
        wage: { type: x.wageType, monthly: tl(x.amount) },
        monthlyHours,
        overtimeHours: null,
        excessHours: null,
        holidayWorkDays: null,
        earnings: [],
        deductions: [],
        besRate: null,
        advances: [],
        garnishments: [],
        incentive,
        year: { prior, minimumPrior: sum(legals.slice(0, i).map(minimumTaxBase)) },
        insurance: { yearlyLimit: ZERO, used: ZERO },
      })
      prior = prior.add(s.taxBase)
      const text = (m: typeof prior) => m.toDecimalString()
      out.push({ month, gross: text(s.gross), sgk: text(s.sgkEmployee.add(s.unemploymentEmployee)), incomeTax: text(s.tax.subtract(s.taxExemption)), stampTax: text(s.stamp.subtract(s.stampExemption)), net: text(s.net), employerCost: text(s.employerCost) })
    }
    return out
  },
})
