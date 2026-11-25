import type { HttpContext } from '@adonisjs/core/http'
import HrEmployee from '../models/hr_employee.ts'
import HrDepartment from '../models/hr_department.ts'
import hrService from '../services/hr_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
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
  async index({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const departmentFilter = request.input('department', 'all')

    const [stats, departments] = await Promise.all([
      hrService.calculateStats(),
      HrDepartment.query().orderBy('name', 'asc'),
    ])

    let query = HrEmployee.query().preload('department').preload('leaves').orderBy('name', 'asc')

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

    const employees = await query

    return view.render('hr::overview', {
      stats,
      departments,
      employees,
      searchQuery,
      departmentFilter,
      employmentTypes: EMPLOYMENT_TYPE_DEFINITIONS,
      employeeStatuses: EMPLOYEE_STATUS_DEFINITIONS,
    })
  }

  /**
   * ➕ Yeni Çalışan Ekleme Formu
   */
  async create({ view }: HttpContext) {
    const departments = await HrDepartment.query().orderBy('name', 'asc')
    return view.render('hr::employee_form', {
      employee: null,
      departments,
      auditLogs: [],
      employmentTypes: EMPLOYMENT_TYPE_DEFINITIONS,
      employeeStatuses: EMPLOYEE_STATUS_DEFINITIONS,
    })
  }

  /**
   * 💾 Yeni Çalışan Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const jobTitle = (request.input('job_title') || '').trim()
    const departmentId = Number(request.input('department_id')) || null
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
    employee.email = email
    employee.phone = phone
    employee.workLocation = workLocation
    employee.employmentType = isEmploymentType(rawEmpType) ? rawEmpType : 'full_time'
    employee.status = isEmployeeStatus(rawStatus) ? rawStatus : 'active'
    employee.hireDate = hireDate
    await employee.save()

    await audit.log({
      module: 'hr',
      action: 'Çalışan Eklendi',
      summary: `"${name}" (${jobTitle}) personel kartı oluşturuldu.`,
      entityType: 'hr_employee',
      entityId: employee.id,
    })

    session.flash('success', `"${name}" personeli başarıyla kaydedildi.`)
    return response.redirect('/hr')
  }

  /**
   * 🔍 Çalışan Detayı & Düzenleme
   */
  async show({ view, params, response, session }: HttpContext) {
    const employeeId = Number(params.id)
    if (!employeeId) {
      session.flash('error', 'Geçersiz çalışan numarası.')
      return response.redirect('/hr')
    }

    const [employee, departments, auditLogs] = await Promise.all([
      HrEmployee.query().where('id', employeeId).preload('department').preload('leaves').first(),
      HrDepartment.query().orderBy('name', 'asc'),
      audit.getForEntity('hr_employee', employeeId),
    ])

    if (!employee) {
      session.flash('error', 'Çalışan bulunamadı.')
      return response.redirect('/hr')
    }

    return view.render('hr::employee_form', {
      employee,
      departments,
      auditLogs,
      employmentTypes: EMPLOYMENT_TYPE_DEFINITIONS,
      employeeStatuses: EMPLOYEE_STATUS_DEFINITIONS,
    })
  }

  /**
   * ✏️ Çalışan Güncelle
   */
  async update({ params, request, response, session }: HttpContext) {
    const employeeId = Number(params.id)
    const employee = employeeId ? await HrEmployee.find(employeeId) : null
    if (!employee) {
      session.flash('error', 'Çalışan bulunamadı.')
      return response.redirect('/hr')
    }

    employee.name = (request.input('name') || employee.name).trim()
    employee.jobTitle = (request.input('job_title') || employee.jobTitle).trim()
    employee.departmentId = Number(request.input('department_id')) || null
    employee.email = (request.input('email') || '').trim() || null
    employee.phone = (request.input('phone') || '').trim() || null
    employee.workLocation = (
      request.input('work_location') ||
      employee.workLocation ||
      'Merkez Ofis'
    ).trim()

    const inputEmpType = request.input('employment_type')
    if (isEmploymentType(inputEmpType)) {
      employee.employmentType = inputEmpType
    }

    const inputStatus = request.input('status')
    if (isEmployeeStatus(inputStatus)) {
      employee.status = inputStatus
    }

    employee.hireDate = request.input('hire_date', employee.hireDate)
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

    const { default: db } = await import('@adonisjs/lucid/services/db')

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
}
