import db from '@adonisjs/lucid/services/db'
import HrLeave from '../models/hr_leave.ts'
import HrEmployee from '../models/hr_employee.ts'
import HrLeaveAllocation from '../models/hr_leave_allocation.ts'
import hrSettingsService from './hr_settings_service.ts'
import hrWorkforceService from './hr_workforce_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { getLeaveTypeMeta, isLeaveType, type LeaveType } from '../constants.ts'

export interface CreateLeaveRequestInput {
  employeeId: number
  leaveType: string
  startDate: string
  endDate?: string
  days: number
  notes?: string | null
}

/**
 * Senior HR Leave Engine:
 * - Date range validation (endDate >= startDate)
 * - Overlapping approved/pending leave collision check
 * - Annual leave balance verification (insufficient balance guard)
 * - Respects persistent `requireManagerApproval` setting (draft vs auto-approved)
 * - Idempotent approve/reject transitions (prevents double balance deduction!)
 */
class HrLeaveService {
  async createLeaveRequest(input: CreateLeaveRequestInput): Promise<HrLeave> {
    if (!input.employeeId || !input.startDate) {
      throw new Error('Lütfen personel ve başlangıç tarihini seçin.')
    }

    const endDate = input.endDate || input.startDate
    if (endDate < input.startDate) {
      throw new Error('Bitiş tarihi başlangıç tarihinden önce olamaz.')
    }

    let days = Number(input.days) || 0
    if (days <= 0) {
      days = await hrWorkforceService.calculateWorkingDays(input.startDate, endDate)
    }
    days = Math.max(0.5, days)

    const employee = await HrEmployee.find(input.employeeId)
    if (!employee) {
      throw new Error('Personel bulunamadı.')
    }
    if (employee.status === 'terminated') {
      throw new Error('İşten ayrılmış personel için izin talebi açılamaz.')
    }

    // 1. Overlapping leave check (draft or approved)
    const overlapping = await HrLeave.query()
      .where('employee_id', input.employeeId)
      .whereIn('status', ['draft', 'approved'])
      .where('start_date', '<=', endDate)
      .where('end_date', '>=', input.startDate)
      .first()

    if (overlapping) {
      throw new Error(
        `Seçilen tarih aralığı (${input.startDate} – ${endDate}) mevcut bir izin kaydıyla (${overlapping.startDate} – ${overlapping.endDate}) çakışıyor.`
      )
    }

    const validLeaveType: LeaveType = isLeaveType(input.leaveType) ? input.leaveType : 'annual'
    const config = await hrSettingsService.getConfig(employee.companyId ?? null)
    const leaveYear = Number(input.startDate.slice(0, 4)) || new Date().getFullYear()

    // 2. Balance check for annual leave
    if (validLeaveType === 'annual') {
      const alloc = await this.ensureAllocation(
        input.employeeId,
        leaveYear,
        config.defaultAnnualLeaveDays
      )
      if (Number(alloc.remainingDays) < days) {
        throw new Error(
          `Yetersiz yıllık izin bakiyesi! Kalan hak: ${alloc.remainingDays} gün, talep edilen: ${days} gün.`
        )
      }
    }

    const leaveMeta = getLeaveTypeMeta(validLeaveType)

    // 3. Create as 'draft' when manager approval is required (default enterprise behavior)
    const initialStatus = config.requireManagerApproval ? 'draft' : 'approved'

    const leave = await HrLeave.create({
      employeeId: input.employeeId,
      leaveType: validLeaveType,
      startDate: input.startDate,
      endDate,
      days,
      status: initialStatus,
      notes: input.notes?.trim() || null,
    })

    if (initialStatus === 'approved') {
      await this.applyApprovedBalance(leave, employee, config.defaultAnnualLeaveDays)
    }

    await audit.log({
      module: 'hr',
      action: initialStatus === 'approved' ? 'İzin Talebi Onaylandı' : 'İzin Talebi Oluşturuldu',
      summary: `"${employee.name}" için ${days} günlük ${leaveMeta.label} talebi (${initialStatus}) oluşturuldu.`,
      entityType: 'hr_leave',
      entityId: leave.id,
    })

    return leave
  }

  async approveLeave(leaveId: number): Promise<HrLeave> {
    const preCheck = await HrLeave.query().where('id', leaveId).preload('employee').first()
    if (!preCheck) {
      throw new Error('İzin kaydı bulunamadı.')
    }
    const config = await hrSettingsService.getConfig(preCheck.employee?.companyId ?? null)

    const approvedLeave = await db.transaction(async (trx) => {
      const leave = await HrLeave.query({ client: trx })
        .where('id', leaveId)
        .preload('employee')
        .first()

      if (!leave) {
        throw new Error('İzin kaydı bulunamadı.')
      }

      if (leave.status === 'approved') {
        throw new Error('Bu izin talebi zaten onaylanmış (çift onay engellendi).')
      }

      if (leave.status === 'rejected') {
        throw new Error('Reddedilmiş bir izin talebi onaylanamaz.')
      }

      const leaveYear = Number(leave.startDate.slice(0, 4)) || new Date().getFullYear()

      if (leave.leaveType === 'annual') {
        const alloc = await this.ensureAllocation(
          leave.employeeId,
          leaveYear,
          config.defaultAnnualLeaveDays,
          trx
        )
        if (Number(alloc.remainingDays) < Number(leave.days)) {
          throw new Error(
            `Yetersiz yıllık izin bakiyesi! Kalan: ${alloc.remainingDays} gün, talep: ${leave.days} gün.`
          )
        }
        alloc.useTransaction(trx)
        alloc.usedDays = Number(alloc.usedDays) + Number(leave.days)
        alloc.remainingDays = Math.max(0, Number(alloc.totalDays) - alloc.usedDays)
        await alloc.save()
      }

      leave.useTransaction(trx)
      leave.status = 'approved'
      await leave.save()

      const today = new Date().toISOString().split('T')[0]
      if (leave.employee && leave.startDate <= today && leave.endDate >= today) {
        leave.employee.useTransaction(trx)
        leave.employee.status = 'on_leave'
        await leave.employee.save()
      }

      return leave
    })

    await audit.log({
      module: 'hr',
      action: 'İzin Onaylandı',
      summary: `"${approvedLeave.employee?.name}" personelinin ${approvedLeave.days} günlük izin talebi onaylandı.`,
      entityType: 'hr_leave',
      entityId: approvedLeave.id,
    })

    return approvedLeave
  }

  async rejectLeave(leaveId: number): Promise<HrLeave> {
    const leave = await HrLeave.query().where('id', leaveId).preload('employee').first()
    if (!leave) {
      throw new Error('İzin kaydı bulunamadı.')
    }

    if (leave.status === 'rejected') {
      return leave
    }

    const wasApproved = leave.status === 'approved'
    leave.status = 'rejected'
    await leave.save()

    // Refund balance if previously approved annual leave is revoked/rejected
    if (wasApproved && leave.leaveType === 'annual') {
      const leaveYear = Number(leave.startDate.slice(0, 4)) || new Date().getFullYear()
      const alloc = await HrLeaveAllocation.query()
        .where('employee_id', leave.employeeId)
        .where('year', leaveYear)
        .first()
      if (alloc) {
        alloc.usedDays = Math.max(0, Number(alloc.usedDays) - Number(leave.days))
        alloc.remainingDays = Math.min(
          Number(alloc.totalDays),
          Number(alloc.totalDays) - alloc.usedDays
        )
        await alloc.save()
      }
    }

    if (wasApproved && leave.employee && leave.employee.status === 'on_leave') {
      leave.employee.status = 'active'
      await leave.employee.save()
    }

    await audit.log({
      module: 'hr',
      action: 'İzin Reddedildi',
      summary: `"${leave.employee?.name}" personelinin izin talebi reddedildi.`,
      entityType: 'hr_leave',
      entityId: leave.id,
    })

    return leave
  }

  private async ensureAllocation(
    employeeId: number,
    year: number,
    defaultDays: number,
    trx?: any
  ): Promise<HrLeaveAllocation> {
    const query = trx ? HrLeaveAllocation.query({ client: trx }) : HrLeaveAllocation.query()
    let alloc = await query.where('employee_id', employeeId).where('year', year).first()

    if (!alloc) {
      alloc = await HrLeaveAllocation.create(
        {
          employeeId,
          year,
          totalDays: defaultDays,
          usedDays: 0,
          remainingDays: defaultDays,
        },
        trx ? { client: trx } : undefined
      )
    }

    return alloc
  }

  private async applyApprovedBalance(
    leave: HrLeave,
    employee: HrEmployee,
    defaultDays: number
  ): Promise<void> {
    if (leave.leaveType === 'annual') {
      const leaveYear = Number(leave.startDate.slice(0, 4)) || new Date().getFullYear()
      const alloc = await this.ensureAllocation(leave.employeeId, leaveYear, defaultDays)
      alloc.usedDays = Number(alloc.usedDays) + Number(leave.days)
      alloc.remainingDays = Math.max(0, Number(alloc.totalDays) - alloc.usedDays)
      await alloc.save()
    }

    const today = new Date().toISOString().split('T')[0]
    if (leave.startDate <= today && leave.endDate >= today) {
      employee.status = 'on_leave'
      await employee.save()
    }
  }
}

export const hrLeaveService = new HrLeaveService()
export default hrLeaveService
