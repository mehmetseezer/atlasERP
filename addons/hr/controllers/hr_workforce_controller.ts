import type { HttpContext } from '@adonisjs/core/http'
import HrEmployee from '../models/hr_employee.ts'
import HrShift, { type HrShiftType } from '../models/hr_shift.ts'
import HrShiftAssignment from '../models/hr_shift_assignment.ts'
import HrPublicHoliday from '../models/hr_public_holiday.ts'
import HrLeave from '../models/hr_leave.ts'
import HrLeaveAllocation from '../models/hr_leave_allocation.ts'
import HrAttendance from '../models/hr_attendance.ts'
import HrPayslip from '../models/hr_payslip.ts'
import HrAsset from '../models/hr_asset.ts'
import HrAnnouncement from '../models/hr_announcement.ts'
import hrWorkforceService from '../services/hr_workforce_service.ts'
import hrOperationsService from '../services/hr_operations_service.ts'

export default class HrWorkforceController {
  /**
   * 🙋 Çalışan Self-Servis Portalı (ESS — /hr/me)
   */
  async ess({ view, auth }: HttpContext) {
    const user = auth.user
    let employee: HrEmployee | null = null

    if (user) {
      employee = await HrEmployee.query()
        .where('user_id', user.id)
        .orWhere('email', user.email)
        .preload('department')
        .preload('manager')
        .first()
    }
    if (!employee) {
      employee = await HrEmployee.query()
        .where('status', 'active')
        .preload('department')
        .preload('manager')
        .orderBy('id', 'asc')
        .first()
    }

    const today = new Date().toISOString().split('T')[0]
    const currentYear = new Date().getFullYear()

    const [allocation, todayAttendance, leaves, payslips, assets, upcomingHolidays, announcements] =
      employee
        ? await Promise.all([
            HrLeaveAllocation.query()
              .where('employee_id', employee.id)
              .where('year', currentYear)
              .first(),
            HrAttendance.query()
              .where('employee_id', employee.id)
              .where('date', today)
              .orderBy('id', 'desc')
              .first(),
            HrLeave.query().where('employee_id', employee.id).orderBy('id', 'desc').limit(8),
            HrPayslip.query().where('employee_id', employee.id).orderBy('id', 'desc').limit(6),
            HrAsset.query()
              .where('employee_id', employee.id)
              .where('status', 'assigned')
              .orderBy('id', 'desc'),
            HrPublicHoliday.query()
              .where('holiday_date', '>=', today)
              .orderBy('holiday_date', 'asc')
              .limit(6),
            HrAnnouncement.query()
              .orderBy('is_pinned', 'desc')
              .orderBy('published_at', 'desc')
              .limit(6),
          ])
        : [null, null, [], [], [], [], []]

    return view.render('hr::ess', {
      employee,
      today,
      allocation,
      todayAttendance,
      leaves,
      payslips,
      assets,
      upcomingHolidays,
      announcements,
    })
  }

  /**
   * ⏱️ Self-Servis Hızlı Mesai Giriş (Check-in)
   */
  async essCheckIn({ request, response, session }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    if (!employeeId) {
      session.flash('error', 'Çalışan profili bulunamadı.')
      return response.redirect('/hr/me')
    }
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    await hrOperationsService.recordAttendance({
      employeeId,
      date: now.toISOString().split('T')[0],
      checkIn: `${hh}:${mm}`,
      notes: 'Self-Servis Portalı Girişi',
    })
    session.flash('success', `Mesai girişiniz (${hh}:${mm}) kaydedildi.`)
    return response.redirect('/hr/me')
  }

  /**
   * ⏱️ Self-Servis Hızlı Mesai Çıkış (Check-out)
   */
  async essCheckOut({ params, response, session }: HttpContext) {
    const attendanceId = Number(params.id)
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    try {
      await hrOperationsService.checkOutAttendance(attendanceId, `${hh}:${mm}`)
      session.flash('success', `Mesai çıkışınız (${hh}:${mm}) kaydedildi.`)
    } catch (error: any) {
      session.flash('error', error.message || 'Mesai çıkışı kaydedilemedi.')
    }
    return response.redirect('/hr/me')
  }

  /**
   * 📆 Vardiya Şablonları & Ekip Planlama (/hr/shifts)
   */
  async shifts({ view }: HttpContext) {
    const [shifts, assignments, employees] = await Promise.all([
      HrShift.query().orderBy('id', 'asc'),
      HrShiftAssignment.query()
        .preload('employee')
        .preload('shift')
        .orderBy('start_date', 'desc')
        .limit(50),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    return view.render('hr::shifts', { shifts, assignments, employees })
  }

  async storeShift({ request, response, session, activeCompanyId }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const code = (request.input('code') || '').trim()
    if (!name || !code) {
      session.flash('error', 'Vardiya adı ve kodu zorunludur.')
      return response.redirect('/hr/shifts')
    }

    await hrWorkforceService.createShift({
      name,
      code,
      startTime: request.input('start_time') || '09:00',
      endTime: request.input('end_time') || '18:00',
      breakMinutes: Number(request.input('break_minutes') ?? 60),
      shiftType: (request.input('shift_type') || 'day') as HrShiftType,
      color: request.input('color') || '#0ea5e9',
      companyId: activeCompanyId ?? null,
    })

    session.flash('success', `"${name}" vardiya şablonu oluşturuldu.`)
    return response.redirect('/hr/shifts')
  }

  async assignShift({ request, response, session, activeCompanyId }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const shiftId = Number(request.input('shift_id'))
    const startDate = request.input('start_date') || new Date().toISOString().split('T')[0]

    if (!employeeId || !shiftId) {
      session.flash('error', 'Lütfen çalışan ve vardiya seçin.')
      return response.redirect('/hr/shifts')
    }

    try {
      await hrWorkforceService.assignShift({
        employeeId,
        shiftId,
        startDate,
        endDate: request.input('end_date') || null,
        notes: request.input('notes') || null,
        companyId: activeCompanyId ?? null,
      })
      session.flash('success', 'Vardiya ataması kaydedildi.')
    } catch (error: any) {
      session.flash('error', error.message || 'Vardiya atanamadı.')
    }
    return response.redirect('/hr/shifts')
  }

  /**
   * 🗓️ Resmi Tatil Takvimi (/hr/holidays)
   */
  async holidays({ view, request }: HttpContext) {
    const year = Number(request.input('year')) || new Date().getFullYear()
    const holidays = await HrPublicHoliday.query()
      .where('year', year)
      .orderBy('holiday_date', 'asc')

    return view.render('hr::holidays', { holidays, year })
  }

  async storeHoliday({ request, response, session, activeCompanyId }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const holidayDate = (request.input('holiday_date') || '').trim()
    if (!name || !holidayDate) {
      session.flash('error', 'Tatil adı ve tarihi zorunludur.')
      return response.redirect('/hr/holidays')
    }

    await hrWorkforceService.createPublicHoliday({
      name,
      holidayDate,
      isHalfDay: request.input('is_half_day') === 'on' || request.input('is_half_day') === 'true',
      isRecurring:
        request.input('is_recurring') === 'on' || request.input('is_recurring') === 'true',
      companyId: activeCompanyId ?? null,
    })

    session.flash('success', `"${name}" resmi tatil takvimine eklendi.`)
    return response.redirect('/hr/holidays')
  }

  async destroyHoliday({ params, response, session }: HttpContext) {
    const id = Number(params.id)
    const row = id ? await HrPublicHoliday.find(id) : null
    if (row) {
      await row.delete()
      session.flash('success', 'Resmi tatil kaydı silindi.')
    }
    return response.redirect('/hr/holidays')
  }
}
