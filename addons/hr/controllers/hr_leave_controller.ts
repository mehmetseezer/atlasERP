import type { HttpContext } from '@adonisjs/core/http'
import HrLeave from '../models/hr_leave.ts'
import HrEmployee from '../models/hr_employee.ts'
import HrLeaveAllocation from '../models/hr_leave_allocation.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { isLeaveType, LEAVE_TYPE_DEFINITIONS, getLeaveTypeMeta } from '../constants.ts'

export default class HrLeaveController {
  /**
   * 📋 İzin Talepleri ve Bakiye Hakediş Listesi
   */
  async index({ view, request }: HttpContext) {
    const statusFilter = request.input('status', 'all')
    const currentYear = new Date().getFullYear()

    let query = HrLeave.query().preload('employee').orderBy('id', 'desc')

    if (statusFilter && statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    const [leaves, allocations] = await Promise.all([
      query,
      HrLeaveAllocation.query().where('year', currentYear).preload('employee').orderBy('id', 'asc'),
    ])

    return view.render('hr::leaves', {
      leaves,
      allocations,
      currentYear,
      statusFilter,
      leaveTypes: LEAVE_TYPE_DEFINITIONS,
    })
  }

  /**
   * ➕ Yeni İzin Talebi Formu
   */
  async create({ view }: HttpContext) {
    const employees = await HrEmployee.query()
      .where('status', '!=', 'terminated')
      .orderBy('name', 'asc')
    return view.render('hr::leave_form', {
      employees,
      leaveTypes: LEAVE_TYPE_DEFINITIONS,
    })
  }

  /**
   * 💾 Yeni İzin Talebi Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const rawLeaveType = request.input('leave_type')
    const startDate = request.input('start_date')
    const endDate = request.input('end_date') || startDate
    const days = Math.max(0.5, Number(request.input('days')) || 1)
    const notes = (request.input('notes') || '').trim()
    const currentYear = new Date().getFullYear()

    if (!employeeId || !startDate) {
      session.flash('error', 'Lütfen personel ve başlangıç tarihini seçin.')
      return response.redirect().back()
    }

    const employee = await HrEmployee.find(employeeId)
    const validLeaveType = isLeaveType(rawLeaveType) ? rawLeaveType : 'annual'
    const leaveMeta = getLeaveTypeMeta(validLeaveType)

    const leave = new HrLeave()
    leave.employeeId = employeeId
    leave.leaveType = validLeaveType
    leave.startDate = startDate
    leave.endDate = endDate
    leave.days = days
    leave.status = 'approved' // Otomatik onay
    leave.notes = notes || null
    await leave.save()

    // Bakiye düşümü (Yıllık izin ise)
    if (validLeaveType === 'annual') {
      let alloc = await HrLeaveAllocation.query()
        .where('employee_id', employeeId)
        .where('year', currentYear)
        .first()
      if (!alloc) {
        alloc = await HrLeaveAllocation.create({
          employeeId,
          year: currentYear,
          totalDays: 14,
          usedDays: 0,
          remainingDays: 14,
        })
      }
      alloc.usedDays += days
      alloc.remainingDays = Math.max(0, alloc.totalDays - alloc.usedDays)
      await alloc.save()
    }

    if (employee) {
      employee.status = 'on_leave'
      await employee.save()
    }

    await audit.log({
      module: 'hr',
      action: 'İzin Talebi Onaylandı',
      summary: `"${employee?.name}" için ${days} günlük ${leaveMeta.label} kaydı oluşturuldu.`,
      entityType: 'hr_leave',
      entityId: leave.id,
    })

    session.flash('success', 'İzin talebi başarıyla kaydedildi.')
    return response.redirect('/hr/leaves')
  }

  /**
   * ✅ İzin Talebini Onayla
   */
  async approve({ params, response, session }: HttpContext) {
    const leaveId = Number(params.id)
    const leave = leaveId
      ? await HrLeave.query().where('id', leaveId).preload('employee').first()
      : null
    if (leave) {
      leave.status = 'approved'
      await leave.save()

      const currentYear = new Date().getFullYear()
      if (leave.leaveType === 'annual') {
        let alloc = await HrLeaveAllocation.query()
          .where('employee_id', leave.employeeId)
          .where('year', currentYear)
          .first()
        if (alloc) {
          alloc.usedDays += Number(leave.days)
          alloc.remainingDays = Math.max(0, alloc.totalDays - alloc.usedDays)
          await alloc.save()
        }
      }

      if (leave.employee) {
        leave.employee.status = 'on_leave'
        await leave.employee.save()
      }

      await audit.log({
        module: 'hr',
        action: 'İzin Onaylandı',
        summary: `"${leave.employee?.name}" personelinin izin talebi onaylandı.`,
        entityType: 'hr_leave',
        entityId: leave.id,
      })

      session.flash('success', 'İzin onaylandı.')
    }
    return response.redirect().back()
  }

  /**
   * ❌ İzin Talebini Reddet
   */
  async reject({ params, response, session }: HttpContext) {
    const leaveId = Number(params.id)
    const leave = leaveId
      ? await HrLeave.query().where('id', leaveId).preload('employee').first()
      : null
    if (leave) {
      leave.status = 'rejected'
      await leave.save()

      if (leave.employee && leave.employee.status === 'on_leave') {
        const otherActiveLeaves = await HrLeave.query()
          .where('employee_id', leave.employee.id)
          .where('status', 'approved')
          .where('id', '!=', leave.id)
          .count('* as total')
        const count = Number((otherActiveLeaves[0] as unknown as { total: number })?.total ?? 0)
        if (count === 0) {
          leave.employee.status = 'active'
          await leave.employee.save()
        }
      }

      await audit.log({
        module: 'hr',
        action: 'İzin Reddedildi',
        summary: `"${leave.employee?.name || 'Personel'}" izin talebi reddedildi.`,
        entityType: 'hr_leave',
        entityId: leave.id,
      })

      session.flash('warning', 'İzin talebi reddedildi.')
    }
    return response.redirect().back()
  }
}
