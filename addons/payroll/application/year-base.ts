/** Personelin yıl içindeki önceki vergi matrahı ve ayın çıkış ödemesinde kullanılan prim matrahı (iş kuralı 3). */
import type { Money } from '@atlas/kernel'
import { sum, tl } from '../domain/legal.ts'
import type { ContractRow } from './contract.ts'
import type { SlipRow } from './slip.ts'
import type { PayrollTables } from './tables.ts'
import type { TerminationRow } from './termination.ts'

export interface YearRecords {
  readonly contracts: readonly ContractRow[]
  /** Yılın verilen aya kadarki satırları (ay dahil) */
  readonly slips: readonly SlipRow[]
  readonly terminations: readonly TerminationRow[]
}
export interface YearBase {
  readonly taxBase: Money
  readonly insuranceRelief: Money
  /** Aynı ayın çıkış ödemesinde prime esas alınan tutar */
  readonly sgkUsed: Money
}

export async function yearRecords(t: PayrollTables, month: string, employeeId?: string): Promise<YearRecords> {
  const [from, before] = [`${month.slice(0, 4)}-01`, `${month}~`]
  const employee = employeeId ? { employee_id: employeeId } : {}
  return {
    contracts: await t.contracts.find(employee),
    slips: await t.slips.select({ where: { ...employee, month: { from, before } } }),
    terminations: await t.terminations.select({ where: { ...employee, status: 'approved', last_day: { from, before } } }),
  }
}

/**
 * Ayın bordro satırı öncesindeki toplamlar. Aynı ayda önce yapılan çıkış hesabı matraha girer; satırdan sonra yapılan
 * girmez, çünkü o hesap satırın matrahını zaten katmıştır.
 */
export function baseBeforeSlip(r: YearRecords, employeeId: string, month: string): YearBase {
  const slips = r.slips.filter((s) => s.employee_id === employeeId && s.month < month)
  const paid = r.terminations.filter((x) => x.employee_id === employeeId)
  const sameMonth = paid.filter((x) => x.last_day.startsWith(month) && !x.after_slip)
  return {
    taxBase: sum([...opening(r, employeeId, month), ...slips.map((s) => tl(s.gv_base)), ...paid.filter((x) => x.last_day.slice(0, 7) < month).map((x) => tl(x.tax_base)), ...sameMonth.map((x) => tl(x.tax_base))]),
    insuranceRelief: sum(slips.map((s) => tl(s.insurance_relief))),
    sgkUsed: sum(sameMonth.map((x) => tl(x.sgk_base))),
  }
}
/** Çıkış hesabı öncesindeki matrah: ayın satırı hesaplandıysa o da sayılır. */
export function baseBeforeTermination(r: YearRecords, employeeId: string, month: string, own?: string): { readonly taxBase: Money; readonly slip: SlipRow | undefined } {
  const slips = r.slips.filter((s) => s.employee_id === employeeId)
  const others = r.terminations.filter((x) => x.employee_id === employeeId && x.id !== own)
  return { taxBase: sum([...opening(r, employeeId, month), ...slips.map((s) => tl(s.gv_base)), ...others.map((x) => tl(x.tax_base))]), slip: slips.find((s) => s.month === month) }
}
/** Yıl içinde başka işverenden ya da programdan devreden matrah; ait olduğu yıl, tanımın başladığı yıldır. */
const opening = (r: YearRecords, employeeId: string, month: string): Money[] =>
  r.contracts.filter((c) => c.employee_id === employeeId && c.opening_tax_base && c.valid_from.slice(0, 4) === month.slice(0, 4) && c.valid_from.slice(0, 7) <= month).map((c) => tl(c.opening_tax_base))

/** Tarihte geçerli ücret tanımı */
export const contractAt = (contracts: readonly ContractRow[], employeeId: string, date: string): ContractRow | undefined =>
  contracts.filter((c) => c.employee_id === employeeId && c.valid_from <= date).sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1))[0]
