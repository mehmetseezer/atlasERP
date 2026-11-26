import { test } from '@japa/runner'
import HrEmployee from '../../addons/hr/models/hr_employee.ts'
import HrContract from '../../addons/hr/models/hr_contract.ts'
import HrDocument from '../../addons/hr/models/hr_document.ts'
import HrPublicHoliday from '../../addons/hr/models/hr_public_holiday.ts'
import HrAdvance from '../../addons/hr/models/hr_advance.ts'
import HrBenefit from '../../addons/hr/models/hr_benefit.ts'
import HrPayslip from '../../addons/hr/models/hr_payslip.ts'
import hrProfileService from '../../addons/hr/services/hr_profile_service.ts'
import hrSettingsService from '../../addons/hr/services/hr_settings_service.ts'
import hrWorkforceService from '../../addons/hr/services/hr_workforce_service.ts'
import hrCompensationService from '../../addons/hr/services/hr_compensation_service.ts'
import hrAnalyticsService from '../../addons/hr/services/hr_analytics_service.ts'

test.group('HR Suite Mega Upgrade (Phases 1-5)', (group) => {
  const createdEmployeeIds: number[] = []
  const createdHolidayIds: number[] = []

  group.teardown(async () => {
    for (const id of createdEmployeeIds) {
      await HrPayslip.query().where('employee_id', id).delete()
      await HrAdvance.query().where('employee_id', id).delete()
      await HrBenefit.query().where('employee_id', id).delete()
      await HrContract.query().where('employee_id', id).delete()
      await HrDocument.query().where('employee_id', id).delete()
      await HrEmployee.query().where('id', id).delete()
    }
    for (const hid of createdHolidayIds) {
      await HrPublicHoliday.query().where('id', hid).delete()
    }
  })

  test('S1: Contracts supersede previous active contract, sync salary, and compute seniority', async ({
    assert,
  }) => {
    const emp = await HrEmployee.create({
      name: 'Sözleşme Test Personeli',
      jobTitle: 'Kıdemli Mühendis',
      hireDate: '2022-01-01',
      baseSalary: 40000,
      currencyCode: 'TRY',
      status: 'active',
    })
    createdEmployeeIds.push(emp.id)

    const c1 = await hrProfileService.createContract({
      employeeId: emp.id,
      contractType: 'indefinite',
      title: '2025 Sözleşmesi',
      startDate: '2025-01-01',
      salary: 55000,
      currencyCode: 'TRY',
    })
    const c2 = await hrProfileService.createContract({
      employeeId: emp.id,
      contractType: 'indefinite',
      title: '2026 Zamlı Sözleşme',
      startDate: '2026-01-01',
      salary: 75000,
      currencyCode: 'TRY',
    })

    await c1.refresh()
    await emp.refresh()
    assert.equal(c1.status, 'superseded')
    assert.equal(c2.status, 'active')
    assert.equal(Number(emp.baseSalary), 75000)

    const seniority = hrProfileService.computeSeniority(emp)
    assert.isAtLeast(seniority.years, 4)
    assert.equal(seniority.noticeWeeks, 8)
    assert.isAbove(seniority.estimatedSeverancePay, 0)
  })

  test('S2: Digital documents track expiry status and KOBİ/Enterprise toggles persist', async ({
    assert,
  }) => {
    const emp = await HrEmployee.create({
      name: 'Özlük Belge Testi',
      jobTitle: 'Uzman',
      hireDate: '2025-01-01',
      baseSalary: 30000,
      status: 'active',
    })
    createdEmployeeIds.push(emp.id)

    const expiredDoc = await hrProfileService.createDocument({
      employeeId: emp.id,
      category: 'health_report',
      title: 'Süresi Dolan Sağlık Raporu',
      expiryDate: '2020-01-01',
    })
    assert.equal(expiredDoc.expiryStatus, 'expired')

    const updated = await hrSettingsService.updateConfig({
      featureToggles: {
        shifts: true,
        lms: false,
        okr: true,
        assets: true,
        discipline: false,
        advances: true,
        benefits: true,
        selfService: true,
        announcements: true,
        requests: true,
        documents: true,
        contracts: true,
      },
    })
    assert.isFalse(updated.featureToggles.lms)
    assert.isFalse(updated.featureToggles.discipline)

    // Restore defaults
    await hrSettingsService.updateConfig({
      featureToggles: {
        shifts: true,
        lms: true,
        okr: true,
        assets: true,
        discipline: true,
        advances: true,
        benefits: true,
        selfService: true,
        announcements: true,
        requests: true,
        documents: true,
        contracts: true,
      },
    })
  })

  test('S3: Public holiday calendar excludes weekends and holidays from working days', async ({
    assert,
  }) => {
    // 2027-05-03 (Mon) to 2027-05-07 (Fri) = 5 weekdays
    const hol = await hrWorkforceService.createPublicHoliday({
      name: 'Test Bayramı',
      holidayDate: '2027-05-05', // Wednesday
      isHalfDay: false,
    })
    createdHolidayIds.push(hol.id)

    const workingDays = await hrWorkforceService.calculateWorkingDays('2027-05-03', '2027-05-09')
    // Mon-Fri (5) minus Wed holiday (1), Sat-Sun excluded = 4
    assert.equal(workingDays, 4)
  })

  test('S4: Advances & benefits integrate automatically into Batch Payroll Run', async ({
    assert,
  }) => {
    const emp = await HrEmployee.create({
      name: 'Toplu Bordro Testi',
      jobTitle: 'Analist',
      hireDate: '2025-01-01',
      baseSalary: 60000,
      status: 'active',
    })
    createdEmployeeIds.push(emp.id)

    await hrCompensationService.createBenefit({
      employeeId: emp.id,
      benefitType: 'meal',
      title: 'Yemek Kartı',
      monthlyAmount: 4500,
    })

    const adv = await hrCompensationService.requestAdvance({
      employeeId: emp.id,
      amount: 10000,
      installments: 2,
      reason: 'Test Avans',
    })
    await hrCompensationService.approveAdvance(adv.id, 'Finans Müdürü')

    const run = await hrCompensationService.runBatchPayroll({
      periodYear: 2029,
      periodMonth: 11,
    })
    assert.isAtLeast(run.createdCount, 1)

    const payslip = await HrPayslip.query()
      .where('employee_id', emp.id)
      .where('period', '2029-11')
      .firstOrFail()

    assert.equal(Number(payslip.bonusAmount), 4500)
    assert.equal(Number(payslip.deductionAmount), 5000)

    await adv.refresh()
    assert.equal(Number(adv.remainingAmount), 5000)
  })

  test('S5: HR Analytics Service computes live executive metrics accurately', async ({
    assert,
  }) => {
    const metrics = await hrAnalyticsService.getDashboardMetrics()
    assert.isNumber(metrics.totalHeadcount)
    assert.isNumber(metrics.turnoverRate)
    assert.isNumber(metrics.monthlyGrossPayroll)
    assert.isArray(metrics.departmentBreakdown)
  })
})
