import { roundMoney } from '../../../app/utils/money.ts'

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
   */
  calculate(grossSalary: number): PayrollCalculation {
    const gross = Number(grossSalary) || 0
    const sgkWorker = roundMoney(gross * 0.14)
    const unemploymentWorker = roundMoney(gross * 0.01)
    const taxBase = roundMoney(gross - (sgkWorker + unemploymentWorker))
    const incomeTax = roundMoney(taxBase * 0.15)
    const stampTax = roundMoney(gross * 0.00759)
    const netSalary = roundMoney(gross - (sgkWorker + unemploymentWorker + incomeTax + stampTax))

    const sgkEmployer = roundMoney(gross * 0.205)
    const unemploymentEmployer = roundMoney(gross * 0.02)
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
