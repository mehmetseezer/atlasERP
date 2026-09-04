import type { HttpContext } from '@adonisjs/core/http'
import HrDepartment from '../models/hr_department.ts'
import HrEmployee from '../models/hr_employee.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class HrDepartmentController {
  /**
   * 🏢 Departmanlar Listesi
   */
  async index({ view }: HttpContext) {
    const departments = await HrDepartment.query().preload('employees').orderBy('name', 'asc')
    return view.render('hr::departments', { departments })
  }

  /**
   * 💾 Yeni Departman Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const managerName = (request.input('manager_name') || '').trim()
    const description = (request.input('description') || '').trim()

    if (!name) {
      session.flash('error', 'Lütfen departman adını girin.')
      return response.redirect().back()
    }

    const dept = new HrDepartment()
    dept.name = name
    dept.managerName = managerName || null
    dept.description = description || null
    await dept.save()

    await audit.log({
      module: 'hr',
      action: 'Departman Oluşturuldu',
      summary: `"${name}" departmanı eklendi.`,
      entityType: 'hr_department',
      entityId: dept.id,
    })

    session.flash('success', `"${name}" departmanı oluşturuldu.`)
    return response.redirect('/hr/departments')
  }

  /**
   * 🗑️ Departman Sil (İlişki Güvenliği ile)
   */
  async destroy({ params, response, session }: HttpContext) {
    const deptId = Number(params.id)
    const dept = deptId ? await HrDepartment.find(deptId) : null
    if (dept) {
      // 🛡️ Bütünlük Kalkanı: Departmana bağlı çalışan var mı?
      const empCount = await HrEmployee.query().where('department_id', dept.id).count('* as total')
      const total = Number((empCount[0] as unknown as { total: number })?.total ?? 0)

      if (total > 0) {
        session.flash(
          'error',
          `"${dept.name}" departmanına bağlı ${total} çalışan bulunmaktadır. Departmanı silmeden önce çalışanların departmanını değiştirin.`
        )
        return response.redirect('/hr/departments')
      }

      const name = dept.name
      await dept.delete()

      await audit.log({
        module: 'hr',
        action: 'Departman Silindi',
        summary: `"${name}" departmanı silindi.`,
        entityType: 'hr_department',
      })

      session.flash('success', `"${name}" departmanı silindi.`)
    }
    return response.redirect('/hr/departments')
  }
}
