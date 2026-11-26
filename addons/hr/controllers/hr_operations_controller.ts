import type { HttpContext } from '@adonisjs/core/http'
import HrAttendance from '../models/hr_attendance.ts'
import HrAsset from '../models/hr_asset.ts'
import HrAppraisal from '../models/hr_appraisal.ts'
import HrEmployee from '../models/hr_employee.ts'
import HrDepartment from '../models/hr_department.ts'
import hrOperationsService from '../services/hr_operations_service.ts'
import hrSettingsService from '../services/hr_settings_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'

export default class HrOperationsController {
  /**
   * ⏱️ Puantaj & Devam Takibi
   */
  async attendance({ view, request, response }: HttpContext) {
    const dateFilter = (request.input('date') || '').trim()
    const employeeId = Number(request.input('employee_id')) || 0

    let query = HrAttendance.query()
      .preload('employee', (q) => q.preload('department'))
      .orderBy('date', 'desc')
      .orderBy('id', 'desc')

    if (dateFilter) {
      query = query.where('date', dateFilter)
    }
    if (employeeId > 0) {
      query = query.where('employee_id', employeeId)
    }

    if (request.input('export') === 'csv') {
      const allRows = await query
      return sendCsvExport(
        response,
        'puantaj_kayitlari',
        [
          { header: 'Tarih', value: (r) => r.date },
          { header: 'Personel', value: (r) => r.employee?.name || '' },
          { header: 'Giriş', value: (r) => r.checkIn },
          { header: 'Çıkış', value: (r) => r.checkOut || '' },
          { header: 'Çalışma (Saat)', value: (r) => Number(r.workedHours) || 0 },
          { header: 'Fazla Mesai (Saat)', value: (r) => Number(r.overtimeHours) || 0 },
          { header: 'Durum', value: (r) => r.status },
        ],
        allRows
      )
    }

    const [paginated, employees] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      HrEmployee.query().where('status', '!=', 'terminated').orderBy('name', 'asc'),
    ])

    return view.render('hr::attendance', {
      attendances: paginated.data,
      pagination: paginated.meta,
      employees,
      dateFilter,
      employeeId,
      today: new Date().toISOString().split('T')[0],
    })
  }

  async storeAttendance({ request, response, session, activeCompanyId }: HttpContext) {
    try {
      const config = await hrSettingsService.getConfig(activeCompanyId ?? null)
      const standardDailyHours = Math.max(1, config.weeklyWorkHours / 5)

      await hrOperationsService.recordAttendance({
        employeeId: Number(request.input('employee_id')),
        date: request.input('date') || new Date().toISOString().split('T')[0],
        checkIn: request.input('check_in') || '09:00',
        checkOut: request.input('check_out') || null,
        status: request.input('status') || 'present',
        notes: request.input('notes'),
        standardDailyHours,
      })

      session.flash('success', 'Puantaj kaydı eklendi.')
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Puantaj kaydedilemedi.')
    }
    return response.redirect('/hr/attendance')
  }

  async checkOut({ params, request, response, session, activeCompanyId }: HttpContext) {
    try {
      const config = await hrSettingsService.getConfig(activeCompanyId ?? null)
      const standardDailyHours = Math.max(1, config.weeklyWorkHours / 5)
      const now = new Date()
      const defaultOut = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

      await hrOperationsService.checkOutAttendance(
        Number(params.id),
        request.input('check_out') || defaultOut,
        standardDailyHours
      )
      session.flash('success', 'Çıkış saati ve çalışma süresi hesaplandı.')
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Çıkış işlenemedi.')
    }
    return response.redirect().back()
  }

  /**
   * 🌳 Organizasyon Şeması
   */
  async orgChart({ view }: HttpContext) {
    const [orgTree, departments] = await Promise.all([
      hrOperationsService.buildOrgTree(),
      HrDepartment.query().preload('employees').orderBy('name', 'asc'),
    ])

    return view.render('hr::org_chart', { orgTree, departments })
  }

  /**
   * 💻 Zimmet Yönetimi
   */
  async assets({ view, request, response }: HttpContext) {
    const statusFilter = request.input('status', 'all')
    let query = HrAsset.query().preload('employee').orderBy('id', 'desc')

    if (statusFilter && statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    if (request.input('export') === 'csv') {
      const allAssets = await query
      return sendCsvExport(
        response,
        'personel_zimmetleri',
        [
          { header: 'Zimmet Kodu', value: (a) => a.code },
          { header: 'Personel', value: (a) => a.employee?.name || '' },
          { header: 'Ekipman', value: (a) => a.name },
          { header: 'Kategori', value: (a) => a.category },
          { header: 'Seri No', value: (a) => a.serialNumber || '' },
          { header: 'Teslim Tarihi', value: (a) => a.assignedDate },
          { header: 'İade Tarihi', value: (a) => a.returnedDate || '' },
          { header: 'Durum', value: (a) => a.status },
        ],
        allAssets
      )
    }

    const [paginated, employees] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      HrEmployee.query().where('status', '!=', 'terminated').orderBy('name', 'asc'),
    ])

    return view.render('hr::assets', {
      assets: paginated.data,
      pagination: paginated.meta,
      employees,
      statusFilter,
      today: new Date().toISOString().split('T')[0],
    })
  }

  async storeAsset({ request, response, session }: HttpContext) {
    try {
      const asset = await hrOperationsService.assignAsset({
        employeeId: Number(request.input('employee_id')),
        name: request.input('name') || '',
        category: request.input('category') || 'laptop',
        serialNumber: request.input('serial_number'),
        assignedDate: request.input('assigned_date'),
        notes: request.input('notes'),
      })
      session.flash('success', `[${asset.code}] zimmet kaydı oluşturuldu.`)
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Zimmet atanamadı.')
    }
    return response.redirect('/hr/assets')
  }

  async returnAsset({ params, response, session }: HttpContext) {
    try {
      const asset = await hrOperationsService.returnAsset(Number(params.id))
      session.flash('success', `[${asset.code}] zimmet iade alındı.`)
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Zimmet iade alınamadı.')
    }
    return response.redirect().back()
  }

  /**
   * 🏆 Performans Değerlendirme
   */
  async appraisals({ view, request, response }: HttpContext) {
    const periodFilter = (request.input('period') || '').trim()
    let query = HrAppraisal.query()
      .preload('employee', (q) => q.preload('department'))
      .preload('reviewer')
      .orderBy('id', 'desc')

    if (periodFilter) {
      query = query.where('period', periodFilter)
    }

    if (request.input('export') === 'csv') {
      const allAppraisals = await query
      return sendCsvExport(
        response,
        'performans_degerlendirmeleri',
        [
          { header: 'Dönem', value: (a) => a.period },
          { header: 'Personel', value: (a) => a.employee?.name || '' },
          { header: 'Değerlendiren', value: (a) => a.reviewer?.name || '' },
          { header: 'Puan (5 üzerinden)', value: (a) => Number(a.score) || 0 },
          { header: 'Durum', value: (a) => a.status },
          { header: 'Hedef Özeti', value: (a) => a.goalsSummary || '' },
        ],
        allAppraisals
      )
    }

    const [paginated, employees] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      HrEmployee.query().where('status', '!=', 'terminated').orderBy('name', 'asc'),
    ])

    return view.render('hr::appraisals', {
      appraisals: paginated.data,
      pagination: paginated.meta,
      employees,
      periodFilter,
      defaultPeriod: `${new Date().getFullYear()}-Q${Math.ceil((new Date().getMonth() + 1) / 3)}`,
    })
  }

  async storeAppraisal({ request, response, session }: HttpContext) {
    try {
      await hrOperationsService.createAppraisal({
        employeeId: Number(request.input('employee_id')),
        reviewerId: Number(request.input('reviewer_id')) || null,
        period: request.input('period') || '',
        score: Number(request.input('score')) || 3,
        goalsSummary: request.input('goals_summary'),
        strengths: request.input('strengths'),
        improvements: request.input('improvements'),
        notes: request.input('notes'),
      })
      session.flash('success', 'Performans değerlendirmesi kaydedildi.')
    } catch (error) {
      session.flash(
        'error',
        error instanceof Error ? error.message : 'Değerlendirme kaydedilemedi.'
      )
    }
    return response.redirect('/hr/appraisals')
  }

  async completeAppraisal({ params, response, session }: HttpContext) {
    try {
      await hrOperationsService.completeAppraisal(Number(params.id))
      session.flash('success', 'Performans değerlendirmesi tamamlandı olarak işaretlendi.')
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'İşlem başarısız.')
    }
    return response.redirect().back()
  }

  /**
   * ✅ Onboarding / Offboarding Kontrol Listesi İşlemleri
   */
  async toggleChecklist({ params, response, session }: HttpContext) {
    try {
      await hrOperationsService.toggleChecklistItem(Number(params.id))
      session.flash('success', 'Kontrol listesi güncellendi.')
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Güncelleme başarısız.')
    }
    return response.redirect().back()
  }

  async generateChecklist({ params, request, response, session }: HttpContext) {
    try {
      const type = request.input('type') === 'offboarding' ? 'offboarding' : 'onboarding'
      await hrOperationsService.createDefaultChecklist(Number(params.id), type)
      session.flash(
        'success',
        type === 'onboarding'
          ? 'İşe başlama (Onboarding) kontrol listesi oluşturuldu.'
          : 'İşten çıkış (Offboarding) kontrol listesi oluşturuldu.'
      )
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Liste oluşturulamadı.')
    }
    return response.redirect().back()
  }
}
