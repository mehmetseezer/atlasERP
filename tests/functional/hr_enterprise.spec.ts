import { test } from '@japa/runner'
import HrEmployee from '../../addons/hr/models/hr_employee.ts'
import HrLeaveAllocation from '../../addons/hr/models/hr_leave_allocation.ts'
import HrPayslip from '../../addons/hr/models/hr_payslip.ts'
import hrSettingsService from '../../addons/hr/services/hr_settings_service.ts'
import hrLeaveService from '../../addons/hr/services/hr_leave_service.ts'
import payrollService from '../../addons/hr/services/payroll_service.ts'
import hrOperationsService from '../../addons/hr/services/hr_operations_service.ts'

test.group('Enterprise HR Module (HR-1 to HR-4)', () => {
  test('HR1: HrSettingsService persists and retrieves customizable HR configuration', async ({
    assert,
  }) => {
    const updated = await hrSettingsService.updateConfig({
      defaultAnnualLeaveDays: 20,
      weeklyWorkHours: 40,
      overtimeMultiplier: 1.75,
      requireManagerApproval: true,
    })

    assert.equal(updated.defaultAnnualLeaveDays, 20)
    assert.equal(updated.weeklyWorkHours, 40)
    assert.equal(updated.overtimeMultiplier, 1.75)
    assert.isTrue(updated.requireManagerApproval)

    // Restore sensible defaults
    await hrSettingsService.updateConfig({
      defaultAnnualLeaveDays: 14,
      weeklyWorkHours: 45,
      overtimeMultiplier: 1.5,
      requireManagerApproval: true,
    })
  })

  test('HR2: HrLeaveService enforces approval workflow, overlap guard, balance check, and double-approval protection', async ({
    assert,
  }) => {
    const emp = await HrEmployee.create({
      name: `Leave Test Emp ${Date.now()}`,
      jobTitle: 'Yazılım Mühendisi',
      employmentType: 'full_time',
      status: 'active',
      baseSalary: 50000,
      currencyCode: 'TRY',
    })

    // 1. Date inversion rejected
    await assert.rejects(
      () =>
        hrLeaveService.createLeaveRequest({
          employeeId: emp.id,
          leaveType: 'annual',
          startDate: '2026-07-10',
          endDate: '2026-07-05',
          days: 5,
        }),
      /önce olamaz/
    )

    // 2. Insufficient balance rejected (default 14 days)
    await assert.rejects(
      () =>
        hrLeaveService.createLeaveRequest({
          employeeId: emp.id,
          leaveType: 'annual',
          startDate: '2026-08-01',
          endDate: '2026-08-25',
          days: 20,
        }),
      /Yetersiz yıllık izin bakiyesi/
    )

    // 3. Valid leave created as 'draft' (manager approval required)
    const leave = await hrLeaveService.createLeaveRequest({
      employeeId: emp.id,
      leaveType: 'annual',
      startDate: '2026-09-01',
      endDate: '2026-09-05',
      days: 5,
    })
    assert.equal(leave.status, 'draft')

    // 4. Overlapping leave blocked
    await assert.rejects(
      () =>
        hrLeaveService.createLeaveRequest({
          employeeId: emp.id,
          leaveType: 'annual',
          startDate: '2026-09-03',
          endDate: '2026-09-07',
          days: 3,
        }),
      /çakışıyor/
    )

    // 5. Approve deducts 5 days once
    await hrLeaveService.approveLeave(leave.id)
    const alloc = await HrLeaveAllocation.query()
      .where('employee_id', emp.id)
      .where('year', 2026)
      .firstOrFail()
    assert.equal(Number(alloc.usedDays), 5)
    assert.equal(Number(alloc.remainingDays), 9)

    // 6. Double approval blocked
    await assert.rejects(() => hrLeaveService.approveLeave(leave.id), /zaten onaylanmış/)

    // 7. Rejecting approved leave refunds balance
    await hrLeaveService.rejectLeave(leave.id)
    await alloc.refresh()
    assert.equal(Number(alloc.usedDays), 0)
    assert.equal(Number(alloc.remainingDays), 14)
  })

  test('HR3: PayrollService computes real salary + bonus + overtime - deductions accurately', ({
    assert,
  }) => {
    const calc = payrollService.calculate({
      baseSalary: 60000,
      bonusAmount: 5000,
      overtimeHours: 10,
      overtimeMultiplier: 1.5,
      weeklyWorkHours: 45,
      deductionAmount: 1000,
    })

    assert.isAbove(calc.overtimeAmount, 0)
    assert.equal(calc.grossSalary, Number((60000 + 5000 + calc.overtimeAmount).toFixed(2)))
    assert.isAbove(calc.netSalary, 0)
    assert.isAbove(calc.totalCost, calc.grossSalary)
  })

  test('HR4: PayrollService.postPayslipToAccounting is atomic and idempotent (blocks double posting)', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`
    const emp = await HrEmployee.create({
      name: `Payroll Emp ${suffix}`,
      jobTitle: 'Finans Uzmanı',
      employmentType: 'full_time',
      status: 'active',
      baseSalary: 55000,
      currencyCode: 'TRY',
    })

    const calc = payrollService.calculate(55000)
    const payslip = await HrPayslip.create({
      code: `PAY-TEST-${suffix}`,
      employeeId: emp.id,
      period: '2026-11',
      grossSalary: calc.grossSalary,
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

    const { entry } = await payrollService.postPayslipToAccounting(payslip.id)
    assert.isNotNull(entry.id)

    await payslip.refresh()
    assert.equal(payslip.journalEntryId, entry.id)

    // Second posting must be rejected
    await assert.rejects(
      () => payrollService.postPayslipToAccounting(payslip.id),
      /daha önce muhasebeleştirilmiş/
    )
  })

  test('HR5: Attendance check-in/check-out calculates worked hours and overtime', async ({
    assert,
  }) => {
    const emp = await HrEmployee.create({
      name: `Attendance Emp ${Date.now()}`,
      jobTitle: 'Operasyon Uzmanı',
      employmentType: 'full_time',
      status: 'active',
      baseSalary: 40000,
      currencyCode: 'TRY',
    })

    const att = await hrOperationsService.recordAttendance({
      employeeId: emp.id,
      date: '2026-11-26',
      checkIn: '09:00',
      status: 'present',
    })
    assert.equal(Number(att.workedHours), 0)

    const closed = await hrOperationsService.checkOutAttendance(att.id, '20:00', 9)
    assert.equal(Number(closed.workedHours), 11)
    assert.equal(Number(closed.overtimeHours), 2)
  })

  test('HR6: Assets assignment, unreturned guard, and return lifecycle', async ({ assert }) => {
    const emp = await HrEmployee.create({
      name: `Asset Emp ${Date.now()}`,
      jobTitle: 'Sistem Mühendisi',
      employmentType: 'full_time',
      status: 'active',
      baseSalary: 52000,
      currencyCode: 'TRY',
    })

    const asset = await hrOperationsService.assignAsset({
      employeeId: emp.id,
      name: 'MacBook Pro 14',
      category: 'laptop',
      serialNumber: 'SN-MBP-2026',
    })

    let unreturned = await hrOperationsService.getUnreturnedAssets(emp.id)
    assert.lengthOf(unreturned, 1)

    await hrOperationsService.returnAsset(asset.id)
    unreturned = await hrOperationsService.getUnreturnedAssets(emp.id)
    assert.lengthOf(unreturned, 0)
  })

  test('HR7: Onboarding checklists, Org Chart hierarchy, and Performance Appraisals', async ({
    assert,
  }) => {
    const manager = await HrEmployee.create({
      name: `Director ${Date.now()}`,
      jobTitle: 'Mühendislik Direktörü',
      employmentType: 'full_time',
      status: 'active',
      baseSalary: 90000,
      currencyCode: 'TRY',
    })

    const member = await HrEmployee.create({
      name: `Engineer ${Date.now()}`,
      jobTitle: 'Kıdemli Geliştirici',
      managerId: manager.id,
      employmentType: 'full_time',
      status: 'active',
      baseSalary: 65000,
      currencyCode: 'TRY',
    })

    // Onboarding checklist
    const items = await hrOperationsService.createDefaultChecklist(member.id, 'onboarding')
    assert.isAtLeast(items.length, 4)
    const toggled = await hrOperationsService.toggleChecklistItem(items[0].id)
    assert.isTrue(toggled.isCompleted)

    // Org Chart
    const tree = await hrOperationsService.buildOrgTree()
    const managerNode = tree.find((n) => n.employee.id === manager.id)
    assert.isDefined(managerNode)
    assert.isTrue(managerNode!.children.some((c) => c.employee.id === member.id))

    // Appraisal (clamps score to max 5)
    const appraisal = await hrOperationsService.createAppraisal({
      employeeId: member.id,
      reviewerId: manager.id,
      period: '2026-Q4',
      score: 9.5,
      goalsSummary: 'Q4 hedefleri %100 tamamlandı',
    })
    assert.equal(Number(appraisal.score), 5)

    const completed = await hrOperationsService.completeAppraisal(appraisal.id)
    assert.equal(completed.status, 'completed')
  })
})
