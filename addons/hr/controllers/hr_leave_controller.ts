import type { HttpContext } from '@adonisjs/core/http'
import HrLeave from '../models/hr_leave.ts'
import HrEmployee from '../models/hr_employee.ts'
import HrLeaveAllocation from '../models/hr_leave_allocation.ts'
import hrLeaveService from '../services/hr_leave_service.ts'
import { LEAVE_TYPE_DEFINITIONS } from '../constants.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'

export default class HrLeaveController {
  /**
   * 📋 İzin Talepleri ve Bakiye Hakediş Listesi (Sayfalı + Excel/CSV Export)
   */
  async index({ view, request, response }: HttpContext) {
    const statusFilter = request.input('status', 'all')
    const currentYear = new Date().getFullYear()

    let query = HrLeave.query().preload('employee').orderBy('id', 'desc')

    if (statusFilter && statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    if (request.input('export') === 'csv') {
      const allLeaves = await query
      return sendCsvExport(
        response,
        'izin_talepleri',
        [
          { header: 'Personel', value: (l) => l.employee?.name || '' },
          { header: 'İzin Türü', value: (l) => l.leaveTypeMeta.label },
          { header: 'Başlangıç', value: (l) => l.startDate },
          { header: 'Bitiş', value: (l) => l.endDate },
          { header: 'Süre (Gün)', value: (l) => l.days },
          { header: 'Durum', value: (l) => l.status },
          { header: 'Notlar', value: (l) => l.notes || '' },
        ],
        allLeaves
      )
    }

    const [paginatedLeaves, allocations] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      HrLeaveAllocation.query().where('year', currentYear).preload('employee').orderBy('id', 'asc'),
    ])

    return view.render('hr::leaves', {
      leaves: paginatedLeaves.data,
      pagination: paginatedLeaves.meta,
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
   * 💾 Yeni İzin Talebi Kaydet (Çakışma, Bakiye & Yönetici Onayı Kontrollü)
   */
  async store({ request, response, session }: HttpContext) {
    try {
      const leave = await hrLeaveService.createLeaveRequest({
        employeeId: Number(request.input('employee_id')),
        leaveType: request.input('leave_type'),
        startDate: request.input('start_date'),
        endDate: request.input('end_date'),
        days: Number(request.input('days')) || 1,
        notes: request.input('notes'),
      })

      session.flash(
        'success',
        leave.status === 'draft'
          ? 'İzin talebi oluşturuldu ve yönetici onayına gönderildi.'
          : 'İzin talebi başarıyla kaydedildi ve onaylandı.'
      )
      return response.redirect('/hr/leaves')
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'İzin talebi kaydedilemedi.')
      return response.redirect().back()
    }
  }

  /**
   * ✅ İzin Talebini Onayla (Çift Onay & Bakiye Korumalı)
   */
  async approve({ params, response, session }: HttpContext) {
    try {
      await hrLeaveService.approveLeave(Number(params.id))
      session.flash('success', 'İzin talebi onaylandı ve bakiye güncellendi.')
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'İzin onaylanamadı.')
    }
    return response.redirect().back()
  }

  /**
   * ❌ İzin Talebini Reddet (Onaylıysa Bakiye İadeli)
   */
  async reject({ params, response, session }: HttpContext) {
    try {
      await hrLeaveService.rejectLeave(Number(params.id))
      session.flash('warning', 'İzin talebi reddedildi.')
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'İzin reddedilemedi.')
    }
    return response.redirect().back()
  }
}
