import { roundMoney } from '../../../app/utils/money.ts'
import { PAYROLL_RATES } from '../constants.ts'

export interface PayrollCalculation {
  grossSalary: number
  sgkWorker: number
  unemploymentWorker: number
  taxBase: number
  incomeTax: number
  stampTax: number
  netSalary: number
  sgkEmployer: number
  unemploymentEmployer: number
  totalCost: number
}

export class PayrollService {
  /**
   * 📊 Standart Bordro Kesinti & Maliyet Hesaplaması
   * Oranlar: hr/constants.ts → PAYROLL_RATES (SGK 4/a 2024)
   */
  calculate(grossSalary: number): PayrollCalculation {
    const gross = Number(grossSalary) || 0
    const sgkWorker = roundMoney(gross * PAYROLL_RATES.SGK_WORKER)
    const unemploymentWorker = roundMoney(gross * PAYROLL_RATES.UNEMPLOYMENT_WORKER)
    const taxBase = roundMoney(gross - (sgkWorker + unemploymentWorker))
    const incomeTax = roundMoney(taxBase * PAYROLL_RATES.INCOME_TAX)
    const stampTax = roundMoney(gross * PAYROLL_RATES.STAMP_TAX)
    const netSalary = roundMoney(gross - (sgkWorker + unemploymentWorker + incomeTax + stampTax))

    const sgkEmployer = roundMoney(gross * PAYROLL_RATES.SGK_EMPLOYER)
    const unemploymentEmployer = roundMoney(gross * PAYROLL_RATES.UNEMPLOYMENT_EMPLOYER)
    const totalCost = roundMoney(gross + sgkEmployer + unemploymentEmployer)

    return {
      grossSalary: gross,
      sgkWorker,
      unemploymentWorker,
      taxBase,
      incomeTax,
      stampTax,
      netSalary,
      sgkEmployer,
      unemploymentEmployer,
      totalCost,
    }
  }
}

export default new PayrollService()
