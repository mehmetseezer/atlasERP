import type { HttpContext } from '@adonisjs/core/http'
import HrJobPosition from '../models/hr_job_position.ts'
import HrApplicant from '../models/hr_applicant.ts'
import HrDepartment from '../models/hr_department.ts'
import HrEmployee from '../models/hr_employee.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class HrRecruitmentController {
  /**
   * 👔 Açık Pozisyonlar & İlanlar Listesi
   */
  async jobs({ view }: HttpContext) {
    const [jobs, departments] = await Promise.all([
      HrJobPosition.query().preload('department').preload('applicants').orderBy('id', 'desc'),
      HrDepartment.query().orderBy('name', 'asc'),
    ])

    return view.render('hr::recruitment/jobs', {
      jobs,
      departments,
    })
  }

  /**
   * 📊 Aday Başvuruları & Kanban Mülakat Hunisi
   */
  async applicants({ view, request }: HttpContext) {
    const jobId = request.input('job_id')
    const searchQuery = (request.input('q') || '').trim()

    let query = HrApplicant.query().preload('job', (jq) => jq.preload('department')).orderBy('id', 'desc')

    if (jobId && jobId !== 'all') {
      query = query.where('job_id', Number(jobId))
    }

    if (searchQuery) {
      query = query.where((q) => {
        q.whereILike('name', `%${searchQuery}%`)
          .orWhereILike('email', `%${searchQuery}%`)
          .orWhereILike('phone', `%${searchQuery}%`)
      })
    }

    const [applicants, jobs] = await Promise.all([
      query,
      HrJobPosition.query().where('status', 'recruiting').orderBy('name', 'asc'),
    ])

    // 5 Aşamalı Mülakat Kanbanı
    const stages = [
      { id: 'initial', name: 'Ön Değerlendirme', color: 'blue', items: applicants.filter((a) => a.stage === 'initial') },
      { id: 'interview', name: 'Mülakat Aşaması', color: 'amber', items: applicants.filter((a) => a.stage === 'interview') },
      { id: 'offer', name: 'Teklif Sunuldu', color: 'purple', items: applicants.filter((a) => a.stage === 'offer') },
      { id: 'hired', name: 'İşe Alındı 🎉', color: 'emerald', items: applicants.filter((a) => a.stage === 'hired') },
      { id: 'refused', name: 'Reddedildi', color: 'slate', items: applicants.filter((a) => a.stage === 'refused') },
    ]

    return view.render('hr::recruitment/kanban', {
      stages,
      jobs,
      selectedJobId: jobId,
      searchQuery,
      totalCount: applicants.length,
    })
  }

  /**
   * ➕ Yeni Açık Pozisyon Oluştur
   */
  async storeJob({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const departmentId = request.input('department_id') ? Number(request.input('department_id')) : null
    const expectedEmployees = Number(request.input('expected_employees')) || 1
    const description = (request.input('description') || '').trim() || null

    if (!name) {
      session.flash('error', 'Pozisyon unvanı zorunludur.')
      return response.redirect().back()
    }

    const job = await HrJobPosition.create({
      name,
      departmentId,
      expectedEmployees,
      status: 'recruiting',
      description,
    })

    await audit.log({
      module: 'hr',
      action: 'Açık İş Pozisyonu Tanımlandı',
      summary: `"${job.name}" açık pozisyon ilanı açıldı.`,
      entityType: 'hr_job_position',
      entityId: job.id,
    })

    session.flash('success', `"${job.name}" iş pozisyonu başarıyla açıldı.`)
    return response.redirect('/hr/recruitment')
  }

  /**
   * ➕ Yeni Aday Başvurusu Ekle
   */
  async storeApplicant({ request, response, session }: HttpContext) {
    const jobId = Number(request.input('job_id'))
    const name = (request.input('name') || '').trim()
    const email = (request.input('email') || '').trim()
    const phone = (request.input('phone') || '').trim() || null
    const notes = (request.input('notes') || '').trim() || null

    if (!jobId || !name || !email) {
      session.flash('error', 'Lütfen pozisyon, aday adı ve e-posta adresini eksiksiz giriniz.')
      return response.redirect().back()
    }

    const rating = Number(request.input('rating')) || Number(request.input('evaluation_score')) || 3

    const applicant = await HrApplicant.create({
      jobId,
      name,
      email,
      phone,
      stage: 'initial',
      evaluationScore: rating,
      notes,
    })

    await audit.log({
      module: 'hr',
      action: 'Aday Başvurusu Alındı',
      summary: `"${applicant.name}" adayı için başvuru kaydı oluşturuldu.`,
      entityType: 'hr_applicant',
      entityId: applicant.id,
    })

    session.flash('success', `"${applicant.name}" aday başvurusu kaydedildi.`)
    return response.redirect('/hr/recruitment/applicants')
  }

  /**
   * 🔄 Aday Aşamasını İlerlet / Değiştir
   */
  async updateStage({ params, request, response, session }: HttpContext) {
    const applicant = await HrApplicant.find(params.id)
    const stage = request.input('stage')
    const wantsJson =
      request.header('accept')?.includes('application/json') ||
      request.header('x-requested-with') === 'XMLHttpRequest'

    if (applicant && stage) {
      applicant.stage = stage
      await applicant.save()

      await audit.log({
        module: 'hr',
        action: 'Aday Aşaması Güncellendi',
        summary: `"${applicant.name}" adayı [${stage}] aşamasına taşındı.`,
        entityType: 'hr_applicant',
        entityId: applicant.id,
      })

      if (wantsJson) {
        return response.json({
          success: true,
          message: `"${applicant.name}" adayı aşaması güncellendi.`,
          applicant: {
            id: applicant.id,
            stage: applicant.stage,
          },
        })
      }

      session.flash('success', 'Aday aşaması güncellendi.')
    }

    if (wantsJson) {
      return response.status(400).json({ success: false, message: 'Aday veya aşama bulunamadı.' })
    }

    return response.redirect().back()
  }

  /**
   * 🎉 Tek Tıkla İşe Al & Çalışan Olarak Kaydet (1-Click Hire to Employee)
   */
  async hireApplicant({ params, response, session }: HttpContext) {
    const applicant = await HrApplicant.query().where('id', params.id).preload('job').first()
    if (!applicant) {
      session.flash('error', 'Aday kaydı bulunamadı.')
      return response.redirect().back()
    }

    applicant.stage = 'hired'
    await applicant.save()

    const today = new Date().toISOString().split('T')[0]

    // Otomatik HrEmployee oluştur
    const emp = await HrEmployee.create({
      name: applicant.name,
      jobTitle: applicant.job ? applicant.job.name : 'Çalışan',
      departmentId: applicant.job ? applicant.job.departmentId : null,
      email: applicant.email,
      phone: applicant.phone,
      workLocation: 'Merkez Ofis',
      employmentType: 'full_time',
      status: 'active',
      hireDate: today,
    })

    await audit.log({
      module: 'hr',
      action: 'Aday İşe Alındı',
      summary: `🎉 "${applicant.name}" adayı işe alındı ve [${emp.name}] adıyla personel kaydı açıldı.`,
      entityType: 'hr_employee',
      entityId: emp.id,
    })

    session.flash('success', `🎉 "${applicant.name}" adayı başarıyla işe alındı ve personel kartı oluşturuldu!`)
    return response.redirect(`/hr/employees/${emp.id}`)
  }
}
