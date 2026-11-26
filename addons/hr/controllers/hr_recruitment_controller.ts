import type { HttpContext } from '@adonisjs/core/http'
import HrJobPosition from '../models/hr_job_position.ts'
import HrApplicant from '../models/hr_applicant.ts'
import HrDepartment from '../models/hr_department.ts'
import HrEmployee from '../models/hr_employee.ts'
import hrOperationsService from '../services/hr_operations_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { isRecruitmentStage, RECRUITMENT_STAGE_DEFINITIONS } from '../constants.ts'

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

    let query = HrApplicant.query()
      .preload('job', (jq) => jq.preload('department'))
      .orderBy('id', 'desc')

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

    // 5 Aşamalı Mülakat Kanbanı SSOT
    const stages = Object.values(RECRUITMENT_STAGE_DEFINITIONS).map((st) => ({
      id: st.code,
      name: st.name,
      color: st.color,
      items: applicants.filter((a) => a.stage === st.code),
    }))

    const columns = {
      initial: applicants.filter((a) => a.stage === 'initial'),
      first_interview: applicants.filter((a) => a.stage === 'interview'),
      second_interview: [] as HrApplicant[],
      offer: applicants.filter((a) => a.stage === 'offer'),
      hired: applicants.filter((a) => a.stage === 'hired'),
    }

    return view.render('hr::recruitment/kanban', {
      stages,
      columns,
      applicants,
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
    const departmentId = request.input('department_id')
      ? Number(request.input('department_id'))
      : null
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
    const evaluationScore = Number(request.input('evaluation_score')) || 3
    const notes = (request.input('notes') || '').trim() || null

    if (!jobId || !name || !email) {
      session.flash('error', 'Lütfen pozisyon, aday adı ve e-posta adresini giriniz.')
      return response.redirect().back()
    }

    const applicant = await HrApplicant.create({
      jobId,
      name,
      email,
      phone,
      stage: 'initial',
      evaluationScore,
      notes,
    })

    await audit.log({
      module: 'hr',
      action: 'Yeni Aday Başvurusu',
      summary: `"${applicant.name}" aday başvuru havuzuna eklendi.`,
      entityType: 'hr_applicant',
      entityId: applicant.id,
    })

    session.flash('success', `"${applicant.name}" adayı başarıyla kaydedildi.`)
    return response.redirect('/hr/recruitment/applicants')
  }

  /**
   * 🔀 Adayın Aşamasını Güncelle (Kanban Drag & Drop API / AJAX)
   */
  async updateStage({ params, request, response, session }: HttpContext) {
    const applicantId = Number(params.id)
    const applicant = applicantId ? await HrApplicant.find(applicantId) : null
    const rawStage = request.input('stage')
    const wantsJson =
      request.header('accept')?.includes('application/json') ||
      request.header('x-requested-with') === 'XMLHttpRequest'

    if (applicant && isRecruitmentStage(rawStage)) {
      const oldStage = applicant.stage
      applicant.stage = rawStage
      await applicant.save()

      await audit.log({
        module: 'hr',
        action: 'Aday Aşaması Değiştirildi',
        summary: `"${applicant.name}" adayı "${oldStage}" ➔ "${rawStage}" aşamasına taşındı.`,
        entityType: 'hr_applicant',
        entityId: applicant.id,
      })

      if (wantsJson) {
        return response.json({ success: true, message: 'Aşama güncellendi.' })
      }

      session.flash('success', 'Aşama başarıyla güncellendi.')
      return response.redirect().back()
    }

    if (wantsJson) {
      return response
        .status(400)
        .json({ success: false, message: 'Aday veya geçerli aşama bulunamadı.' })
    }

    session.flash('error', 'Aday veya geçerli aşama bulunamadı.')
    return response.redirect().back()
  }

  /**
   * 🎉 Adayı İşe Al (Çalışan Kartına Dönüştür)
   */
  async hire({ params, response, session }: HttpContext) {
    const applicantId = Number(params.id)
    const applicant = applicantId
      ? await HrApplicant.query().where('id', applicantId).preload('job').first()
      : null

    if (!applicant) {
      session.flash('error', 'Aday bulunamadı.')
      return response.redirect().back()
    }

    applicant.stage = 'hired'
    await applicant.save()

    const employee = await HrEmployee.create({
      name: applicant.name,
      jobTitle: applicant.job?.name || 'Yeni Personel',
      departmentId: applicant.job?.departmentId || null,
      email: applicant.email,
      phone: applicant.phone,
      employmentType: 'full_time',
      status: 'active',
      hireDate: new Date().toISOString().split('T')[0],
      workLocation: 'Merkez Ofis',
    })

    await hrOperationsService.createDefaultChecklist(employee.id, 'onboarding')

    await audit.log({
      module: 'hr',
      action: 'Aday İşe Alındı',
      summary: `"${applicant.name}" adayı işe alındı ve [${employee.name}] personel kartı açıldı.`,
      entityType: 'hr_employee',
      entityId: employee.id,
    })

    session.flash(
      'success',
      `🎉 "${applicant.name}" başarıyla işe alındı ve personel kartı oluşturuldu!`
    )
    return response.redirect(`/hr/employees/${employee.id}`)
  }
}
