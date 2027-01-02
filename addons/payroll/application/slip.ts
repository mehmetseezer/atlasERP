/** Bordro satırı ve kaleminin kalıcı hâli; satırlar yalnızca dönem hesaplanınca yazılır (payroll-run.ts). */
import type { SlipDto, SlipLineDto } from '../contracts/index.ts'

export type SlipRow = {
  id: string
  company_id: string
  period_id: string
  month: string
  employee_id: string
  employee_no: string
  employee_name: string
  department: string
  cost_center: string
  contract_id: string
  sgk_workplace: string
  sgk_no: string
  sgk_status: string
  started_on: string | null
  ended_on: string | null
  days: number
  missing_days: number
  missing_day_code: string | null
  gross: string
  sgk_base: string
  sgk_employee: string
  unemployment_employee: string
  insurance_relief: string
  gv_base: string
  gv_prior: string
  gv: string
  gv_exemption: string
  dv: string
  dv_exemption: string
  net: string
  deductions: string
  payable: string
  sgk_employer: string
  unemployment_employer: string
  incentive_code: string
  incentive_law: string
  incentive_document: string
  incentive_amount: string
  employer_cost: string
  /** Pusulanın gönderildiği adres; gönderilmediyse boş */
  emailed_to: string
  viewed_at: string | null
  created_at: string
}
export type SlipLineRow = {
  id: string
  company_id: string
  slip_id: string
  sequence: number
  kind: string
  code: string
  name: string
  item_id: string | null
  source_id: string | null
  quantity: string | null
  amount: string
}

export const toSlip = (r: SlipRow): SlipDto => ({
  id: r.id,
  periodId: r.period_id,
  month: r.month,
  employeeId: r.employee_id,
  employeeNo: r.employee_no,
  employeeName: r.employee_name,
  department: r.department,
  costCenter: r.cost_center,
  sgkWorkplace: r.sgk_workplace,
  sgkNo: r.sgk_no,
  sgkStatus: r.sgk_status as SlipDto['sgkStatus'],
  startedOn: r.started_on,
  endedOn: r.ended_on,
  days: r.days,
  missingDays: r.missing_days,
  missingDayCode: r.missing_day_code,
  gross: r.gross,
  sgkBase: r.sgk_base,
  sgkEmployee: r.sgk_employee,
  unemploymentEmployee: r.unemployment_employee,
  insuranceRelief: r.insurance_relief,
  taxBase: r.gv_base,
  taxPrior: r.gv_prior,
  tax: r.gv,
  taxExemption: r.gv_exemption,
  stamp: r.dv,
  stampExemption: r.dv_exemption,
  net: r.net,
  deductions: r.deductions,
  payable: r.payable,
  sgkEmployer: r.sgk_employer,
  unemploymentEmployer: r.unemployment_employer,
  incentiveCode: r.incentive_code,
  incentiveLaw: r.incentive_law,
  incentiveDocument: r.incentive_document,
  incentiveAmount: r.incentive_amount,
  employerCost: r.employer_cost,
})
export const toSlipLine = (r: SlipLineRow): SlipLineDto => ({ kind: r.kind as SlipLineDto['kind'], code: r.code, name: r.name, quantity: r.quantity, amount: r.amount })
