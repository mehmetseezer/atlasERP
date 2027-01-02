/**
 * Ücretten kesilen paranın ödeme talepleri (ADR-0085): icra ve nafaka dosya dosya icra dairesine, BES toplamı emeklilik
 * şirketine. Kesinleşince açılır, geri alınınca kalkar; ödenmiş olan geri almayı durdurur.
 */
import { sourceText } from '@atlas/kernel'
import { addDays, monthEnd } from '../domain/calendar.ts'
import { sum, tl } from '../domain/legal.ts'
import type { PayrollDeps } from './deps.ts'
import type { PeriodRow } from './period.ts'
import type { SlipLineRow, SlipRow } from './slip.ts'

const GARNISHMENT = 'payroll.garnishment'
const PENSION = 'payroll.pension'
const COURT: readonly string[] = ['ICRA', 'NAFAKA']

async function lines({ t }: PayrollDeps, slips: readonly SlipRow[]): Promise<Array<{ readonly slip: SlipRow; readonly line: SlipLineRow }>> {
  const out: Array<{ slip: SlipRow; line: SlipLineRow }> = []
  for (const slip of slips) for (const line of await t.slipLines.find({ slip_id: slip.id, kind: 'deduction' })) out.push({ slip, line })
  return out
}

export async function requestDeductions(deps: PayrollDeps, period: PeriodRow, slips: readonly SlipRow[]): Promise<void> {
  const payments = deps.s.payments()
  if (!payments) return
  const all = await lines(deps, slips)
  const payday = period.payment_date ?? monthEnd(period.month)
  const files = new Map((await deps.t.garnishments.find()).map((g) => [g.id, g]))
  for (const { slip, line } of all) {
    if (!COURT.includes(line.code)) continue
    const file = files.get(line.source_id ?? '')
    await payments.request({
      sourceType: GARNISHMENT,
      sourceId: line.id,
      sourceNo: period.number,
      payee: file?.office || line.name,
      amount: line.amount,
      dueDate: payday,
      description: sourceText('{month} ücret kesintisi · {line} · {name}', { month: period.month, line: line.name, name: slip.employee_name }),
    })
  }
  const provider = (await deps.t.settings.findOne({}))?.pension_provider
  const pension = sum(all.filter((x) => x.line.code === 'BES').map((x) => tl(x.line.amount)))
  if (provider && !pension.isZero())
    await payments.request({ sourceType: PENSION, sourceId: period.id, sourceNo: period.number, payee: provider, amount: pension.toDecimalString(), dueDate: addDays(payday, 1), description: sourceText('{month} BES kesintisi', { month: period.month }) })
}

export async function withdrawDeductions(deps: PayrollDeps, period: PeriodRow, slips: readonly SlipRow[]): Promise<void> {
  const payments = deps.s.payments()
  if (!payments) return
  for (const { line } of await lines(deps, slips)) if (COURT.includes(line.code)) await payments.cancel(line.id, GARNISHMENT)
  await payments.cancel(period.id, PENSION)
}

/** Dönemin bu kesintilerden doğan taleplerinin kaynakları */
export const deductionSources = async (deps: PayrollDeps, period: PeriodRow, slips: readonly SlipRow[]): Promise<string[]> => [period.id, ...(await lines(deps, slips)).filter((x) => COURT.includes(x.line.code)).map((x) => x.line.id)]
