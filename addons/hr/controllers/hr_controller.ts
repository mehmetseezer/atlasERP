import type { HttpContext } from '@adonisjs/core/http'
import HrEmployee from '../models/hr_employee.ts'
import HrDepartment from '../models/hr_department.ts'
import HrLeaveAllocation from '../models/hr_leave_allocation.ts'
import HrExpense from '../models/hr_expense.ts'
import HrPayslip from '../models/hr_payslip.ts'
import HrAsset from '../models/hr_asset.ts'
import HrChecklist from '../models/hr_checklist.ts'
import HrAppraisal from '../models/hr_appraisal.ts'
import HrContract, { type HrContractType } from '../models/hr_contract.ts'
import HrDocument, { type HrDocumentCategory } from '../models/hr_document.ts'
import hrService from '../services/hr_service.ts'
import hrOperationsService from '../services/hr_operations_service.ts'
import hrSettingsService from '../services/hr_settings_service.ts'
import hrProfileService from '../services/hr_profile_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import db from '@adonisjs/lucid/services/db'
import {
  isEmploymentType,
  isEmployeeStatus,
  EMPLOYMENT_TYPE_DEFINITIONS,
  EMPLOYEE_STATUS_DEFINITIONS,
} from '../constants.ts'

export default class HrController {
  /**
   * 👥 Çalışanlar Rehberi & İK Panosu
   */
  async index({ view, request, response }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const departmentFilter = request.input('department', 'all')

    const [stats, departments] = await Promise.all([
      hrService.calculateStats(),
      HrDepartment.query().orderBy('name', 'asc'),
    ])

    let query = HrEmployee.query()
      .preload('department')
      .preload('manager')
      .preload('leaves')
      .orderBy('name', 'asc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${searchQuery}%`)
          .orWhereILike('job_title', `%${searchQuery}%`)
          .orWhereILike('email', `%${searchQuery}%`)
      })
    }

    if (departmentFilter && departmentFilter !== 'all') {
      query = query.where('department_id', Number(departmentFilter))
    }

    if (request.input('export') === 'csv') {
      const allEmployees = await query
      return sendCsvExport(
        response,
        'calisanlar',
        [
          { header: 'ID', value: (e) => e.id },
          { header: 'Ad Soyad', value: (e) => e.name },
          { header: 'Unvan', value: (e) => e.jobTitle },
          { header: 'Departman', value: (e) => e.department?.name || '' },
          { header: 'Yönetici', value: (e) => e.manager?.name || '' },
          { header: 'E-Posta', value: (e) => e.email || '' },
          { header: 'Telefon', value: (e) => e.phone || '' },
          { header: 'Lokasyon', value: (e) => e.workLocation || '' },
          { header: 'Brüt Maaş', value: (e) => Number(e.baseSalary) || 0 },
          { header: 'Para Birimi', value: (e) => e.currencyCode || 'TRY' },
          { header: 'İşe Giriş', value: (e) => e.hireDate || '' },
          { header: 'Durum', value: (e) => e.status },
        ],
        allEmployees
      )
    }

    const paginated = await paginateQuery(query, parsePagination(request))

    return view.render('hr::overview', {
      stats,
      departments,
      employees: paginated.data,
      pagination: paginated.meta,
      searchQuery,
      departmentFilter,
      employmentTypes: EMPLOYMENT_TYPE_DEFINITIONS,
      employeeStatuses: EMPLOYEE_STATUS_DEFINITIONS,
    })
  }

  /**
   * ➕ Yeni Çalışan Ekleme Formu
   */
  async create({ view, activeCompanyId }: HttpContext) {
    const [departments, managers, hrConfig] = await Promise.all([
      HrDepartment.query().orderBy('name', 'asc'),
      HrEmployee.query().where('status', '!=', 'terminated').orderBy('name', 'asc'),
      hrSettingsService.getConfig(activeCompanyId ?? null),
    ])
    return view.render('hr::employee_form', {
      employee: null,
      departments,
      managers,
      hrConfig,
      auditLogs: [],
      employmentTypes: EMPLOYMENT_TYPE_DEFINITIONS,
      employeeStatuses: EMPLOYEE_STATUS_DEFINITIONS,
    })
  }

  /**
   * 💾 Yeni Çalışan Kaydet (+ Otomatik Onboarding Kontrol Listesi)
   */
  async store({ request, response, session, activeCompanyId }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const jobTitle = (request.input('job_title') || '').trim()
    const departmentId = Number(request.input('department_id')) || null
    const managerId = Number(request.input('manager_id')) || null
    const email = (request.input('email') || '').trim() || null
    const phone = (request.input('phone') || '').trim() || null
    const workLocation = (request.input('work_location') || 'Merkez Ofis').trim()
    const hireDate = request.input('hire_date') || new Date().toISOString().split('T')[0]

    if (!name || !jobTitle) {
      session.flash('error', 'Lütfen çalışan adı ve unvanını girin.')
      return response.redirect().back()
    }

    const rawEmpType = request.input('employment_type')
    const rawStatus = request.input('status')

    const employee = new HrEmployee()
    employee.name = name
    employee.jobTitle = jobTitle
    employee.departmentId = departmentId
    employee.managerId = managerId
    employee.email = email
    employee.phone = phone
    employee.workLocation = workLocation
    employee.employmentType = isEmploymentType(rawEmpType) ? rawEmpType : 'full_time'
    employee.status = isEmployeeStatus(rawStatus) ? rawStatus : 'active'
    employee.hireDate = hireDate
    employee.baseSalary = Math.max(0, Number(request.input('base_salary')) || 0)
    employee.currencyCode = (request.input('currency_code') || 'TRY').trim().toUpperCase()
    employee.iban = (request.input('iban') || '').trim() || null
    employee.nationalId = (request.input('national_id') || '').trim() || null
    employee.birthDate = (request.input('birth_date') || '').trim() || null
    employee.emergencyContact = (request.input('emergency_contact') || '').trim() || null
    employee.companyId = activeCompanyId ?? null
    await employee.save()

    await hrOperationsService.createDefaultChecklist(employee.id, 'onboarding')

    await audit.log({
      module: 'hr',
      action: 'Çalışan Eklendi',
      summary: `"${name}" (${jobTitle}) personel kartı oluşturuldu ve onboarding listesi başlatıldı.`,
      entityType: 'hr_employee',
      entityId: employee.id,
    })

    session.flash('success', `"${name}" personeli başarıyla kaydedildi.`)
    return response.redirect('/hr')
  }

  /**
   * 🔍 360° Çalışan Profili (Özlük + Maaş + İzin + Masraf + Bordro + Zimmet + Checklist + Timesheet)
   */
  async show({ view, params, response, session, activeCompanyId }: HttpContext) {
    const employeeId = Number(params.id)
    if (!employeeId) {
      session.flash('error', 'Geçersiz çalışan numarası.')
      return response.redirect('/hr')
    }

    const currentYear = new Date().getFullYear()
    const [
      employee,
      departments,
      managers,
      auditLogs,
      allocation,
      expenses,
      payslips,
      assets,
      checklists,
      appraisals,
      timesheetRow,
      hrConfig,
      contracts,
      documents,
    ] = await Promise.all([
      HrEmployee.query()
        .where('id', employeeId)
        .preload('department')
        .preload('manager')
        .preload('subordinates')
        .preload('leaves')
        .first(),
      HrDepartment.query().orderBy('name', 'asc'),
      HrEmployee.query()
        .where('status', '!=', 'terminated')
        .whereNot('id', employeeId)
        .orderBy('name', 'asc'),
      audit.getForEntity('hr_employee', employeeId),
      HrLeaveAllocation.query().where('employee_id', employeeId).where('year', currentYear).first(),
      HrExpense.query().where('employee_id', employeeId).orderBy('id', 'desc').limit(10),
      HrPayslip.query().where('employee_id', employeeId).orderBy('id', 'desc').limit(12),
      HrAsset.query().where('employee_id', employeeId).orderBy('id', 'desc'),
      HrChecklist.query().where('employee_id', employeeId).orderBy('id', 'asc'),
      HrAppraisal.query().where('employee_id', employeeId).orderBy('id', 'desc').limit(5),
      db
        .from('project_timesheets')
        .where('employee_id', employeeId)
        .sum('hours as total_hours')
        .first(),
      hrSettingsService.getConfig(activeCompanyId ?? null),
      HrContract.query().where('employee_id', employeeId).orderBy('start_date', 'desc'),
      HrDocument.query().where('employee_id', employeeId).orderBy('id', 'desc'),
    ])

    if (!employee) {
      session.flash('error', 'Çalışan bulunamadı.')
      return response.redirect('/hr')
    }

    const seniority = hrProfileService.computeSeniority(employee)
    const activeTab = String(params.tab || 'overview')

    return view.render('hr::employee_detail', {
      employee,
      departments,
      managers,
      auditLogs,
      allocation,
      expenses,
      payslips,
      assets,
      checklists,
      appraisals,
      contracts,
      documents,
      seniority,
      activeTab,
      timesheetHours: Number(timesheetRow?.total_hours || 0),
      hrConfig,
      employmentTypes: EMPLOYMENT_TYPE_DEFINITIONS,
      employeeStatuses: EMPLOYEE_STATUS_DEFINITIONS,
    })
  }

  /**
   * ✏️ Çalışan Güncelle (+ İşten Çıkışta Zimmet Uyarısı & Otomatik Offboarding Listesi)
   */
  async update({ params, request, response, session }: HttpContext) {
    const employeeId = Number(params.id)
    const employee = employeeId ? await HrEmployee.find(employeeId) : null
    if (!employee) {
      session.flash('error', 'Çalışan bulunamadı.')
      return response.redirect('/hr')
    }

    const previousStatus = employee.status

    employee.name = (request.input('name') || employee.name).trim()
    employee.jobTitle = (request.input('job_title') || employee.jobTitle).trim()
    employee.departmentId = Number(request.input('department_id')) || null
    const rawManagerId = Number(request.input('manager_id')) || null
    employee.managerId = rawManagerId && rawManagerId !== employee.id ? rawManagerId : null
    employee.email = (request.input('email') || '').trim() || null
    employee.phone = (request.input('phone') || '').trim() || null
    employee.workLocation = (
      request.input('work_location') ||
      employee.workLocation ||
      'Merkez Ofis'
    ).trim()

    if (request.input('base_salary') !== undefined) {
      employee.baseSalary = Math.max(0, Number(request.input('base_salary')) || 0)
    }
    if (request.input('currency_code') !== undefined) {
      employee.currencyCode = (request.input('currency_code') || 'TRY').trim().toUpperCase()
    }
    if (request.input('iban') !== undefined) {
      employee.iban = (request.input('iban') || '').trim() || null
    }
    if (request.input('national_id') !== undefined) {
      employee.nationalId = (request.input('national_id') || '').trim() || null
    }
    if (request.input('birth_date') !== undefined) {
      employee.birthDate = (request.input('birth_date') || '').trim() || null
    }
    if (request.input('emergency_contact') !== undefined) {
      employee.emergencyContact = (request.input('emergency_contact') || '').trim() || null
    }

    // Dynamic custom fields support
    const customFieldsInput = request.input('custom_fields')
    if (customFieldsInput && typeof customFieldsInput === 'object') {
      employee.customFields = JSON.stringify(customFieldsInput)
    }

    const inputEmpType = request.input('employment_type')
    if (isEmploymentType(inputEmpType)) {
      employee.employmentType = inputEmpType
    }

    const inputStatus = request.input('status')
    if (isEmployeeStatus(inputStatus)) {
      employee.status = inputStatus
    }

    employee.hireDate = request.input('hire_date', employee.hireDate)

    if (previousStatus !== 'terminated' && employee.status === 'terminated') {
      employee.terminationDate =
        request.input('termination_date') || new Date().toISOString().split('T')[0]
      await hrOperationsService.createDefaultChecklist(employee.id, 'offboarding')
      const unreturned = await hrOperationsService.getUnreturnedAssets(employee.id)
      if (unreturned.length > 0) {
        session.flash(
          'warning',
          `Dikkat: "${employee.name}" personelinin iade edilmemiş ${unreturned.length} adet zimmeti bulunuyor (${unreturned.map((a) => a.code).join(', ')}). Offboarding kontrol listesi oluşturuldu.`
        )
      }
    }

    await employee.save()

    await audit.log({
      module: 'hr',
      action: 'Çalışan Güncellendi',
      summary: `"${employee.name}" personel bilgileri güncellendi.`,
      entityType: 'hr_employee',
      entityId: employee.id,
    })

    session.flash('success', `"${employee.name}" bilgileri güncellendi.`)
    return response.redirect(`/hr/employees/${employee.id}`)
  }

  /**
   * 🗑️ Çalışan Sil + İlişkisel Veri Bütünlüğü Kalkanı + Otomatik Audit Log
   */
  async destroy({ params, response, session }: HttpContext) {
    const employeeId = Number(params.id)
    const employee = employeeId ? await HrEmployee.find(employeeId) : null
    if (!employee) {
      session.flash('error', 'Silinecek çalışan bulunamadı.')
      return response.redirect('/hr')
    }

    // 🛡️ Bütünlük Kalkanı: Bu çalışana ait izin veya zaman çizelgesi kaydı var mı?
    const [leavesCount, timesheetsCount, projectsCount] = await Promise.all([
      db.from('hr_leaves').where('employee_id', employee.id).count('* as total'),
      db.from('project_timesheets').where('employee_id', employee.id).count('* as total'),
      db.from('projects').where('manager_id', employee.id).count('* as total'),
    ])

    const totalRelations =
      Number(leavesCount[0]?.total ?? 0) +
      Number(timesheetsCount[0]?.total ?? 0) +
      Number(projectsCount[0]?.total ?? 0)

    if (totalRelations > 0) {
      session.flash(
        'error',
        `"${employee.name}" çalışanına ait izin, zaman çizelgesi veya yönettiği proje kayıtları bulunduğu için bu kart silinemez.`
      )
      return response.redirect('/hr')
    }

    const name = employee.name
    await employee.delete()

    await audit.log({
      module: 'hr',
      action: 'Çalışan Silindi',
      summary: `"${name}" personeli sistemden silindi.`,
      entityType: 'hr_employee',
    })

    session.flash('success', `"${name}" personeli silindi.`)
    return response.redirect('/hr')
  }

  /**
   * 📜 Yeni İş Sözleşmesi & Maaş Revizyonu Ekle
   */
  async storeContract({ params, request, response, session, activeCompanyId }: HttpContext) {
    const employeeId = Number(params.id)
    const title = (request.input('title') || '').trim()
    const startDate = request.input('start_date') || new Date().toISOString().split('T')[0]
    const salary = Number(request.input('salary')) || 0

    if (!employeeId || !title) {
      session.flash('error', 'Sözleşme başlığı zorunludur.')
      return response.redirect().back()
    }

    await hrProfileService.createContract({
      employeeId,
      contractType: (request.input('contract_type') || 'indefinite') as HrContractType,
      title,
      startDate,
      endDate: request.input('end_date') || null,
      probationEndDate: request.input('probation_end_date') || null,
      salary,
      currencyCode: request.input('currency_code') || 'TRY',
      notes: request.input('notes') || null,
      companyId: activeCompanyId ?? null,
    })

    session.flash('success', 'İş sözleşmesi kaydedildi ve çalışan brüt maaşı güncellendi.')
    return response.redirect(`/hr/employees/${employeeId}?tab=contracts`)
  }

  /**
   * 📁 Dijital Özlük Belgesi Ekle
   */
  async storeDocument({ params, request, response, session, auth, activeCompanyId }: HttpContext) {
    const employeeId = Number(params.id)
    const title = (request.input('title') || '').trim()
    if (!employeeId || !title) {
      session.flash('error', 'Belge başlığı zorunludur.')
      return response.redirect().back()
    }

    const uploadedFile = request.file('document_file', { size: '10mb' })
    let fileName: string | null = null
    let filePath: string | null = null
    let mimeType: string | null = null
    let fileSize: number | null = null

    if (uploadedFile && uploadedFile.isValid) {
      const safeName = `${Date.now()}_${uploadedFile.clientName.replace(/[^a-zA-Z0-9._-]/g, '_')}`
      await uploadedFile.move('tmp/uploads/hr_documents', { name: safeName })
      fileName = uploadedFile.clientName
      filePath = `tmp/uploads/hr_documents/${safeName}`
      mimeType = uploadedFile.type ? `${uploadedFile.type}/${uploadedFile.subtype}` : null
      fileSize = uploadedFile.size
    }

    await hrProfileService.createDocument({
      employeeId,
      category: (request.input('category') || 'other') as HrDocumentCategory,
      title,
      fileName,
      filePath,
      mimeType,
      fileSize,
      issueDate: request.input('issue_date') || null,
      expiryDate: request.input('expiry_date') || null,
      notes: request.input('notes') || null,
      uploadedBy: auth.user?.fullName || auth.user?.email || 'Sistem',
      companyId: activeCompanyId ?? null,
    })

    session.flash('success', 'Özlük belgesi başarıyla arşivlendi.')
    return response.redirect(`/hr/employees/${employeeId}?tab=documents`)
  }

  /**
   * 🗑️ Özlük Belgesi Sil
   */
  async destroyDocument({ params, response, session }: HttpContext) {
    const docId = Number(params.docId)
    const employeeId = Number(params.id)
    if (docId) {
      await hrProfileService.deleteDocument(docId)
      session.flash('success', 'Özlük belgesi silindi.')
    }
    return response.redirect(`/hr/employees/${employeeId}?tab=documents`)
  }
}
