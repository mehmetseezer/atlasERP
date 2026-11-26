import { DateTime } from 'luxon'
import HrContract, { type HrContractType } from '../models/hr_contract.ts'
import HrDocument, { type HrDocumentCategory } from '../models/hr_document.ts'
import HrEmployee from '../models/hr_employee.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export interface SenioritySummary {
  years: number
  months: number
  totalDays: number
  noticeWeeks: number
  annualLeaveEntitlement: number
  estimatedSeverancePay: number
}

/**
 * Service managing 360-degree employee profile artifacts:
 * - Employment contracts & automatic salary history synchronization
 * - Digital personnel files (documents) & expiration alerts
 * - Turkish Labor Law seniority, notice period & severance calculation
 */
class HrProfileService {
  /**
   * Compute seniority, statutory notice weeks (4857 s. İş Kanunu m.17),
   * annual leave entitlement (m.53), and gross severance estimate.
   */
  computeSeniority(employee: HrEmployee): SenioritySummary {
    const start = employee.hireDate
      ? DateTime.fromISO(employee.hireDate).startOf('day')
      : DateTime.now().startOf('day')
    const end = employee.terminationDate
      ? DateTime.fromISO(employee.terminationDate).startOf('day')
      : DateTime.now().startOf('day')

    if (!start.isValid || !end.isValid || end < start) {
      return {
        years: 0,
        months: 0,
        totalDays: 0,
        noticeWeeks: 2,
        annualLeaveEntitlement: 14,
        estimatedSeverancePay: 0,
      }
    }

    const totalDays = Math.floor(end.diff(start, 'days').days)
    const years = Math.floor(totalDays / 365)
    const months = Math.floor((totalDays % 365) / 30)

    let noticeWeeks = 2
    if (totalDays >= 365 * 3) noticeWeeks = 8
    else if (totalDays >= 547) noticeWeeks = 6
    else if (totalDays >= 180) noticeWeeks = 4

    let annualLeaveEntitlement = 14
    if (years >= 15) annualLeaveEntitlement = 26
    else if (years >= 5) annualLeaveEntitlement = 20

    const baseSalary = Number(employee.baseSalary || 0)
    const estimatedSeverancePay =
      totalDays >= 365 ? Math.round(((baseSalary * totalDays) / 365) * 100) / 100 : 0

    return {
      years,
      months,
      totalDays,
      noticeWeeks,
      annualLeaveEntitlement,
      estimatedSeverancePay,
    }
  }

  /**
   * Create a new employment contract (superseding previous active contract if requested)
   * and synchronize employee baseSalary + currencyCode.
   */
  async createContract(input: {
    employeeId: number
    contractType: HrContractType
    title: string
    startDate: string
    endDate?: string | null
    probationEndDate?: string | null
    salary: number
    currencyCode?: string
    notes?: string | null
    companyId?: number | null
  }): Promise<HrContract> {
    const employee = await HrEmployee.findOrFail(input.employeeId)
    const salary = Math.max(0, Number(input.salary) || 0)
    const currency = (input.currencyCode || employee.currencyCode || 'TRY').trim().toUpperCase()

    // Mark existing active contracts as superseded
    await HrContract.query()
      .where('employee_id', employee.id)
      .where('status', 'active')
      .update({ status: 'superseded' })

    const contract = await HrContract.create({
      employeeId: employee.id,
      contractType: input.contractType || 'indefinite',
      title: input.title.trim(),
      startDate: input.startDate,
      endDate: input.endDate || null,
      probationEndDate: input.probationEndDate || null,
      salary,
      currencyCode: currency,
      status: 'active',
      notes: input.notes || null,
      companyId: input.companyId ?? employee.companyId ?? null,
    })

    // Keep employee master salary in sync
    employee.baseSalary = salary
    employee.currencyCode = currency
    await employee.save()

    await audit.log({
      module: 'hr',
      action: 'Sözleşme / Maaş Güncellemesi',
      summary: `${employee.name} için "${contract.title}" sözleşmesi (${salary} ${currency}) oluşturuldu.`,
      entityType: 'hr_employee',
      entityId: employee.id,
    })

    return contract
  }

  /**
   * Record a digital personnel document with optional expiry tracking.
   */
  async createDocument(input: {
    employeeId: number
    category: HrDocumentCategory
    title: string
    fileName?: string | null
    filePath?: string | null
    mimeType?: string | null
    fileSize?: number | null
    issueDate?: string | null
    expiryDate?: string | null
    notes?: string | null
    uploadedBy?: string | null
    companyId?: number | null
  }): Promise<HrDocument> {
    const employee = await HrEmployee.findOrFail(input.employeeId)
    const doc = await HrDocument.create({
      employeeId: employee.id,
      category: input.category || 'other',
      title: input.title.trim(),
      fileName: input.fileName || null,
      filePath: input.filePath || null,
      mimeType: input.mimeType || null,
      fileSize: input.fileSize ?? null,
      issueDate: input.issueDate || null,
      expiryDate: input.expiryDate || null,
      notes: input.notes || null,
      uploadedBy: input.uploadedBy || null,
      companyId: input.companyId ?? employee.companyId ?? null,
    })

    await audit.log({
      module: 'hr',
      action: 'Özlük Belgesi Eklendi',
      summary: `${employee.name} özlük dosyasına "${doc.title}" belgesi eklendi.`,
      entityType: 'hr_employee',
      entityId: employee.id,
    })

    return doc
  }

  async deleteDocument(documentId: number): Promise<void> {
    const doc = await HrDocument.findOrFail(documentId)
    await doc.delete()
  }

  /**
   * Find documents expiring within the next N days (or already expired).
   */
  async getExpiringDocuments(daysAhead = 30): Promise<HrDocument[]> {
    const cutoff = DateTime.now().plus({ days: daysAhead }).toISODate()!
    return HrDocument.query()
      .whereNotNull('expiry_date')
      .where('expiry_date', '<=', cutoff)
      .preload('employee')
      .orderBy('expiry_date', 'asc')
  }
}

export const hrProfileService = new HrProfileService()
export default hrProfileService
