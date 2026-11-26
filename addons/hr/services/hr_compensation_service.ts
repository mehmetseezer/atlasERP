import HrAdvance from '../models/hr_advance.ts'
import HrBenefit, { type HrBenefitType } from '../models/hr_benefit.ts'
import HrEmployee from '../models/hr_employee.ts'
import HrPayslip from '../models/hr_payslip.ts'
import payrollService from './payroll_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

/**
 * Compensation, Advances, Benefits & Enterprise Batch Payroll Service
 */
class HrCompensationService {
  async requestAdvance(input: {
    employeeId: number
    amount: number
    installments?: number
    reason?: string | null
    companyId?: number | null
  }): Promise<HrAdvance> {
    const amount = Math.max(0, Number(input.amount) || 0)
    if (amount <= 0) throw new Error('Avans tutarı 0’dan büyük olmalıdır.')
    const installments = Math.max(1, Math.min(24, Math.round(Number(input.installments) || 1)))
    const monthlyDeduction = Math.round((amount / installments) * 100) / 100

    return HrAdvance.create({
      employeeId: input.employeeId,
      amount,
      installments,
      remainingAmount: amount,
      monthlyDeduction,
      requestDate: new Date().toISOString().split('T')[0],
      reason: input.reason || null,
      status: 'pending',
      companyId: input.companyId ?? null,
    })
  }

  async approveAdvance(advanceId: number, approverName: string): Promise<HrAdvance> {
    const adv = await HrAdvance.findOrFail(advanceId)
    if (adv.status !== 'pending') {
      throw new Error('Yalnızca bekleyen avans talepleri onaylanabilir.')
    }
    adv.status = 'approved'
    adv.approvedBy = approverName
    await adv.save()

    await audit.log({
      module: 'hr',
      action: 'Avans Onaylandı',
      summary: `#${adv.id} avans talebi (${adv.amount} ₺, ${adv.installments} taksit) ${approverName} tarafından onaylandı.`,
      entityType: 'hr_employee',
      entityId: adv.employeeId,
    })
    return adv
  }

  async rejectAdvance(advanceId: number, approverName: string): Promise<HrAdvance> {
    const adv = await HrAdvance.findOrFail(advanceId)
    if (adv.status !== 'pending') {
      throw new Error('Yalnızca bekleyen avans talepleri reddedilebilir.')
    }
    adv.status = 'rejected'
    adv.approvedBy = approverName
    await adv.save()
    return adv
  }

  async createBenefit(input: {
    employeeId: number
    benefitType: HrBenefitType
    title: string
    monthlyAmount: number
    currencyCode?: string
    startDate?: string
    endDate?: string | null
    isTaxable?: boolean
    companyId?: number | null
  }): Promise<HrBenefit> {
    return HrBenefit.create({
      employeeId: input.employeeId,
      benefitType: input.benefitType || 'meal',
      title: input.title.trim(),
      monthlyAmount: Math.max(0, Number(input.monthlyAmount) || 0),
      currencyCode: (input.currencyCode || 'TRY').trim().toUpperCase(),
      startDate: input.startDate || new Date().toISOString().split('T')[0],
      endDate: input.endDate || null,
      isTaxable: Boolean(input.isTaxable),
      isActive: true,
      companyId: input.companyId ?? null,
    })
  }

  /**
   * Compute monthly active benefit total and pending advance installment deduction
   * for an employee, optionally applying the installment deduction to the advance.
   */
  async computeEmployeeAdjustments(
    employeeId: number,
    applyAdvanceDeduction = false
  ): Promise<{ benefitsTotal: number; advanceDeduction: number }> {
    const [benefits, advances] = await Promise.all([
      HrBenefit.query().where('employee_id', employeeId).where('is_active', true),
      HrAdvance.query()
        .where('employee_id', employeeId)
        .where('status', 'approved')
        .where('remaining_amount', '>', 0),
    ])

    const benefitsTotal =
      Math.round(benefits.reduce((sum, b) => sum + Number(b.monthlyAmount || 0), 0) * 100) / 100

    let advanceDeduction = 0
    for (const adv of advances) {
      const installment = Math.min(Number(adv.monthlyDeduction), Number(adv.remainingAmount))
      advanceDeduction += installment
      if (applyAdvanceDeduction && installment > 0) {
        adv.remainingAmount = Math.max(
          0,
          Math.round((Number(adv.remainingAmount) - installment) * 100) / 100
        )
        if (adv.remainingAmount <= 0) {
          adv.status = 'repaid'
        }
        await adv.save()
      }
    }

    return {
      benefitsTotal,
      advanceDeduction: Math.round(advanceDeduction * 100) / 100,
    }
  }

  /**
   * Enterprise Batch Payroll Run: generates payslips for all active employees
   * (optionally filtered by department) including active benefits & advance deductions.
   */
  async runBatchPayroll(input: {
    periodYear: number
    periodMonth: number
    departmentId?: number | null
  }): Promise<{ createdCount: number; skippedCount: number }> {
    const query = HrEmployee.query().where('status', 'active')
    if (input.departmentId) {
      query.where('department_id', input.departmentId)
    }
    const employees = await query.orderBy('id', 'asc')

    const monthStr = String(input.periodMonth).padStart(2, '0')
    const periodLabel = `${input.periodYear}-${monthStr}`

    let createdCount = 0
    let skippedCount = 0

    for (const emp of employees) {
      const existing = await HrPayslip.query()
        .where('employee_id', emp.id)
        .where('period', periodLabel)
        .first()

      if (existing) {
        skippedCount++
        continue
      }

      const { benefitsTotal, advanceDeduction } = await this.computeEmployeeAdjustments(
        emp.id,
        true
      )
      const calc = payrollService.calculate({
        baseSalary: Number(emp.baseSalary || 0),
        bonusAmount: benefitsTotal,
        deductionAmount: advanceDeduction,
      })

      await HrPayslip.create({
        code: `PAY-${periodLabel}-${String(emp.id).padStart(4, '0')}`,
        employeeId: emp.id,
        period: periodLabel,
        grossSalary: calc.grossSalary,
        bonusAmount: calc.bonusAmount,
        overtimeHours: 0,
        overtimeAmount: 0,
        deductionAmount: calc.deductionAmount,
        sgkWorker: calc.sgkWorker,
        unemploymentWorker: calc.unemploymentWorker,
        incomeTax: calc.incomeTax,
        stampTax: calc.stampTax,
        netSalary: calc.netSalary,
        sgkEmployer: calc.sgkEmployer,
        unemploymentEmployer: calc.unemploymentEmployer,
        totalCost: calc.totalCost,
        status: 'draft',
      })
      createdCount++
    }

    return { createdCount, skippedCount }
  }
}

export const hrCompensationService = new HrCompensationService()
export default hrCompensationService
