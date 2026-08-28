import type { HttpContext } from '@adonisjs/core/http'
import HrEmployee from '../models/hr_employee.ts'
import HrDepartment from '../models/hr_department.ts'
import hrService from '../services/hr_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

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
    })
  }

  /**
   * 💾 Yeni Çalışan Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const jobTitle = (request.input('job_title') || '').trim()
    const departmentId = Number(request.input('department_id')) || null
    const email = (request.input('email') || '').trim()
    const phone = (request.input('phone') || '').trim()
    const workLocation = (request.input('work_location') || 'Merkez Ofis').trim()
    const employmentType = request.input('employment_type', 'full_time')
    const status = request.input('status', 'active')
    const hireDate = request.input('hire_date') || new Date().toISOString().split('T')[0]

    if (!name || !jobTitle) {
      session.flash('error', 'Lütfen çalışan adı ve unvanını girin.')
      return response.redirect().back()
    }

    const employee = new HrEmployee()
    employee.name = name
    employee.jobTitle = jobTitle
    employee.departmentId = departmentId
    employee.email = email || null
    employee.phone = phone || null
    employee.workLocation = workLocation
    employee.employmentType = employmentType as any
    employee.status = status as any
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
    const [employee, departments, auditLogs] = await Promise.all([
      HrEmployee.query().where('id', params.id).preload('department').preload('leaves').first(),
      HrDepartment.query().orderBy('name', 'asc'),
      audit.getForEntity('hr_employee', Number(params.id)),
    ])

    if (!employee) {
      session.flash('error', 'Çalışan bulunamadı.')
      return response.redirect('/hr')
    }

    return view.render('hr::employee_form', {
      employee,
      departments,
      auditLogs,
    })
  }

  /**
   * ✏️ Çalışan Güncelle
   */
  async update({ params, request, response, session }: HttpContext) {
    const employee = await HrEmployee.find(params.id)
    if (!employee) {
      session.flash('error', 'Çalışan bulunamadı.')
      return response.redirect('/hr')
    }

    employee.name = (request.input('name') || employee.name).trim()
    employee.jobTitle = (request.input('job_title') || employee.jobTitle).trim()
    employee.departmentId = Number(request.input('department_id')) || null
    employee.email = (request.input('email') || '').trim() || null
    employee.phone = (request.input('phone') || '').trim() || null
    employee.workLocation = (request.input('work_location') || employee.workLocation || 'Merkez Ofis').trim()
    employee.employmentType = request.input('employment_type', employee.employmentType)
    employee.status = request.input('status', employee.status)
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
   * 🗑️ Çalışan Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const employee = await HrEmployee.find(params.id)
    if (employee) {
      const name = employee.name
      await employee.delete()

      await audit.log({
        module: 'hr',
        action: 'Çalışan Silindi',
        summary: `"${name}" personeli sistemden silindi.`,
        entityType: 'hr_employee',
      })

      session.flash('success', `"${name}" personeli silindi.`)
    }
    return response.redirect('/hr')
  }
}
