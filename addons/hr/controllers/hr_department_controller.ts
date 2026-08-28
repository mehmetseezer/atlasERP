import type { HttpContext } from '@adonisjs/core/http'
import HrDepartment from '../models/hr_department.ts'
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
   * 🗑️ Departman Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const dept = await HrDepartment.find(params.id)
    if (dept) {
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
