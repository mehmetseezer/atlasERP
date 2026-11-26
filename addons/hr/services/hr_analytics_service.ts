import { DateTime } from 'luxon'
import HrEmployee from '../models/hr_employee.ts'
import HrDepartment from '../models/hr_department.ts'
import HrContract from '../models/hr_contract.ts'
import HrAdvance from '../models/hr_advance.ts'
import HrRequest from '../models/hr_request.ts'
import HrJobPosition from '../models/hr_job_position.ts'
import HrApplicant from '../models/hr_applicant.ts'
import hrProfileService from './hr_profile_service.ts'

export interface HrAnalyticsSummary {
  totalHeadcount: number
  activeHeadcount: number
  onLeaveCount: number
  terminatedCount: number
  turnoverRate: number
  monthlyGrossPayroll: number
  averageTenureYears: number
  openPositionsCount: number
  activeApplicantsCount: number
  pendingAdvancesCount: number
  openRequestsCount: number
  departmentBreakdown: Array<{ name: string; count: number; totalSalary: number }>
  expiringDocumentsCount: number
  expiringDocuments: Array<{ id: number; title: string; employeeName: string; expiryDate: string }>
  upcomingProbations: Array<{
    id: number
    employeeName: string
    title: string
    probationEndDate: string
  }>
}

/**
 * Executive HR Analytics Service:
 * Computes live workforce KPIs (Headcount, Turnover %, Payroll Cost, Tenure,
 * Department Distribution, Document Expiry & Probation Alerts).
 */
class HrAnalyticsService {
  async getDashboardMetrics(): Promise<HrAnalyticsSummary> {
    const today = DateTime.now().startOf('day')
    const in30Days = today.plus({ days: 30 }).toISODate()!
    const todayIso = today.toISODate()!

    const [
      employees,
      departments,
      expiringDocs,
      probationContracts,
      openJobs,
      applicants,
      pendingAdvances,
      openRequests,
    ] = await Promise.all([
      HrEmployee.query().preload('department'),
      HrDepartment.query().orderBy('name', 'asc'),
      hrProfileService.getExpiringDocuments(30),
      HrContract.query()
        .where('status', 'active')
        .whereNotNull('probation_end_date')
        .where('probation_end_date', '>=', todayIso)
        .where('probation_end_date', '<=', in30Days)
        .preload('employee')
        .orderBy('probation_end_date', 'asc'),
      HrJobPosition.query().where('status', 'open'),
      HrApplicant.query().whereNotIn('stage', ['hired', 'rejected']),
      HrAdvance.query().where('status', 'pending'),
      HrRequest.query().where('status', 'open'),
    ])

    const totalHeadcount = employees.length
    const activeEmployees = employees.filter((e) => e.status === 'active')
    const onLeaveCount = employees.filter((e) => e.status === 'on_leave').length
    const terminatedCount = employees.filter((e) => e.status === 'terminated').length

    const turnoverRate =
      totalHeadcount > 0 ? Math.round((terminatedCount / totalHeadcount) * 1000) / 10 : 0

    const monthlyGrossPayroll =
      Math.round(activeEmployees.reduce((sum, e) => sum + Number(e.baseSalary || 0), 0) * 100) / 100

    let totalTenureDays = 0
    for (const emp of activeEmployees) {
      if (emp.hireDate) {
        const hire = DateTime.fromISO(emp.hireDate).startOf('day')
        if (hire.isValid && today >= hire) {
          totalTenureDays += today.diff(hire, 'days').days
        }
      }
    }
    const averageTenureYears =
      activeEmployees.length > 0
        ? Math.round((totalTenureDays / activeEmployees.length / 365) * 10) / 10
        : 0

    const deptMap = new Map<string, { count: number; totalSalary: number }>()
    for (const d of departments) {
      deptMap.set(d.name, { count: 0, totalSalary: 0 })
    }
    for (const emp of activeEmployees) {
      const deptName = emp.department?.name || 'Atanmamış'
      const entry = deptMap.get(deptName) || { count: 0, totalSalary: 0 }
      entry.count += 1
      entry.totalSalary += Number(emp.baseSalary || 0)
      deptMap.set(deptName, entry)
    }

    const departmentBreakdown = Array.from(deptMap.entries())
      .map(([name, val]) => ({
        name,
        count: val.count,
        totalSalary: Math.round(val.totalSalary * 100) / 100,
      }))
      .filter((d) => d.count > 0)
      .sort((a, b) => b.count - a.count)

    return {
      totalHeadcount,
      activeHeadcount: activeEmployees.length,
      onLeaveCount,
      terminatedCount,
      turnoverRate,
      monthlyGrossPayroll,
      averageTenureYears,
      openPositionsCount: openJobs.length,
      activeApplicantsCount: applicants.length,
      pendingAdvancesCount: pendingAdvances.length,
      openRequestsCount: openRequests.length,
      departmentBreakdown,
      expiringDocumentsCount: expiringDocs.length,
      expiringDocuments: expiringDocs.slice(0, 10).map((d) => ({
        id: d.id,
        title: d.title,
        employeeName: d.employee?.name || '-',
        expiryDate: d.expiryDate || '-',
      })),
      upcomingProbations: probationContracts.slice(0, 10).map((c) => ({
        id: c.id,
        employeeName: c.employee?.name || '-',
        title: c.title,
        probationEndDate: c.probationEndDate || '-',
      })),
    }
  }
}

export const hrAnalyticsService = new HrAnalyticsService()
export default hrAnalyticsService
