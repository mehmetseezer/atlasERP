import type { HttpContext } from '@adonisjs/core/http'
import HrTraining from '../models/hr_training.ts'
import HrTrainingEnrollment from '../models/hr_training_enrollment.ts'
import HrSkill from '../models/hr_skill.ts'
import HrEmployeeSkill from '../models/hr_employee_skill.ts'
import HrGoal from '../models/hr_goal.ts'
import HrAnnouncement from '../models/hr_announcement.ts'
import HrRequest from '../models/hr_request.ts'
import HrDisciplinaryRecord from '../models/hr_disciplinary_record.ts'
import HrEmployee from '../models/hr_employee.ts'
import HrDepartment from '../models/hr_department.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class HrTalentCultureController {
  // ── 1. EĞİTİM & LMS (/hr/trainings) ────────────────────────────────────────
  async trainings({ view }: HttpContext) {
    const [trainings, enrollments, employees] = await Promise.all([
      HrTraining.query().preload('enrollments').orderBy('start_date', 'desc'),
      HrTrainingEnrollment.query()
        .preload('training')
        .preload('employee')
        .orderBy('id', 'desc')
        .limit(50),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])
    return view.render('hr::trainings', { trainings, enrollments, employees })
  }

  async storeTraining({ request, response, session, activeCompanyId }: HttpContext) {
    const title = (request.input('title') || '').trim()
    if (!title) {
      session.flash('error', 'Eğitim başlığı zorunludur.')
      return response.redirect('/hr/trainings')
    }
    await HrTraining.create({
      title,
      category: request.input('category') || 'technical',
      provider: request.input('provider') || null,
      instructor: request.input('instructor') || null,
      startDate: request.input('start_date') || new Date().toISOString().split('T')[0],
      endDate: request.input('end_date') || null,
      durationHours: Math.max(0.5, Number(request.input('duration_hours')) || 4),
      cost: Math.max(0, Number(request.input('cost')) || 0),
      isMandatory:
        request.input('is_mandatory') === 'on' || request.input('is_mandatory') === 'true',
      status: 'planned',
      description: request.input('description') || null,
      companyId: activeCompanyId ?? null,
    })
    session.flash('success', `"${title}" eğitimi oluşturuldu.`)
    return response.redirect('/hr/trainings')
  }

  async enrollTraining({ request, response, session }: HttpContext) {
    const trainingId = Number(request.input('training_id'))
    const employeeId = Number(request.input('employee_id'))
    if (!trainingId || !employeeId) {
      session.flash('error', 'Lütfen eğitim ve çalışan seçin.')
      return response.redirect('/hr/trainings')
    }
    await HrTrainingEnrollment.firstOrCreate(
      { trainingId, employeeId },
      { trainingId, employeeId, status: 'enrolled' }
    )
    session.flash('success', 'Çalışan eğitime kaydedildi.')
    return response.redirect('/hr/trainings')
  }

  async completeEnrollment({ params, request, response, session }: HttpContext) {
    const enrollment = await HrTrainingEnrollment.find(Number(params.id))
    if (enrollment) {
      enrollment.status = 'completed'
      enrollment.score = request.input('score') ? Number(request.input('score')) : 100
      enrollment.completedAt = new Date().toISOString().split('T')[0]
      enrollment.certificateNo = request.input('certificate_no') || `CERT-${enrollment.id}`
      await enrollment.save()
      session.flash('success', 'Eğitim tamamlama kaydedildi.')
    }
    return response.redirect('/hr/trainings')
  }

  // ── 2. YETKİNLİK & SERTİFİKA MATRİSİ (/hr/skills) ──────────────────────────
  async skills({ view }: HttpContext) {
    const [skills, employeeSkills, employees] = await Promise.all([
      HrSkill.query().orderBy('name', 'asc'),
      HrEmployeeSkill.query().preload('employee').preload('skill').orderBy('id', 'desc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])
    return view.render('hr::skills', { skills, employeeSkills, employees })
  }

  async storeSkill({ request, response, session, activeCompanyId }: HttpContext) {
    const name = (request.input('name') || '').trim()
    if (!name) {
      session.flash('error', 'Yetkinlik adı zorunludur.')
      return response.redirect('/hr/skills')
    }
    await HrSkill.create({
      name,
      category: request.input('category') || 'technical',
      description: request.input('description') || null,
      companyId: activeCompanyId ?? null,
    })
    session.flash('success', `"${name}" yetkinlik kataloğuna eklendi.`)
    return response.redirect('/hr/skills')
  }

  async assignSkill({ request, response, session }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const skillId = Number(request.input('skill_id'))
    const proficiency = Math.max(1, Math.min(5, Number(request.input('proficiency')) || 3))
    if (!employeeId || !skillId) {
      session.flash('error', 'Lütfen çalışan ve yetkinlik seçin.')
      return response.redirect('/hr/skills')
    }

    const existing = await HrEmployeeSkill.query()
      .where('employee_id', employeeId)
      .where('skill_id', skillId)
      .first()

    if (existing) {
      existing.proficiency = proficiency
      existing.expiresAt = request.input('expires_at') || existing.expiresAt
      existing.certificateCode = request.input('certificate_code') || existing.certificateCode
      await existing.save()
    } else {
      await HrEmployeeSkill.create({
        employeeId,
        skillId,
        proficiency,
        certifiedAt: request.input('certified_at') || null,
        expiresAt: request.input('expires_at') || null,
        certificateCode: request.input('certificate_code') || null,
      })
    }

    session.flash('success', 'Çalışan yetkinlik matrisi güncellendi.')
    return response.redirect('/hr/skills')
  }

  // ── 3. OKR & KPI HEDEFLERİ (/hr/goals) ─────────────────────────────────────
  async goals({ view }: HttpContext) {
    const [goals, employees, departments] = await Promise.all([
      HrGoal.query().preload('employee').preload('department').orderBy('id', 'desc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
      HrDepartment.query().orderBy('name', 'asc'),
    ])
    return view.render('hr::goals', { goals, employees, departments })
  }

  async storeGoal({ request, response, session, activeCompanyId }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const title = (request.input('title') || '').trim()
    if (!employeeId || !title) {
      session.flash('error', 'Çalışan ve hedef başlığı zorunludur.')
      return response.redirect('/hr/goals')
    }

    const now = new Date()
    const defaultPeriod = `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`

    await HrGoal.create({
      employeeId,
      departmentId: Number(request.input('department_id')) || null,
      period: (request.input('period') || defaultPeriod).trim(),
      title,
      description: request.input('description') || null,
      metricTarget: request.input('metric_target') || null,
      metricCurrent: request.input('metric_current') || '0',
      progress: Math.max(0, Math.min(100, Number(request.input('progress')) || 0)),
      weight: Math.max(1, Math.min(100, Number(request.input('weight')) || 25)),
      status: 'in_progress',
      companyId: activeCompanyId ?? null,
    })

    session.flash('success', 'OKR / KPI hedefi tanımlandı.')
    return response.redirect('/hr/goals')
  }

  async updateGoalProgress({ params, request, response, session }: HttpContext) {
    const goal = await HrGoal.find(Number(params.id))
    if (goal) {
      const progress = Math.max(0, Math.min(100, Number(request.input('progress')) || 0))
      goal.progress = progress
      if (progress >= 100) goal.status = 'achieved'
      else if (progress > 0) goal.status = 'in_progress'
      await goal.save()
      session.flash('success', `Hedef ilerlemesi %${progress} olarak güncellendi.`)
    }
    return response.redirect('/hr/goals')
  }

  // ── 4. DUYURULAR & İK BELGE TALEPLERİ (/hr/communications) ─────────────────
  async communications({ view }: HttpContext) {
    const [announcements, requests, employees, departments] = await Promise.all([
      HrAnnouncement.query()
        .preload('department')
        .orderBy('is_pinned', 'desc')
        .orderBy('published_at', 'desc'),
      HrRequest.query().preload('employee').orderBy('id', 'desc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
      HrDepartment.query().orderBy('name', 'asc'),
    ])
    return view.render('hr::communications', { announcements, requests, employees, departments })
  }

  async storeAnnouncement({ request, response, session, auth, activeCompanyId }: HttpContext) {
    const title = (request.input('title') || '').trim()
    const body = (request.input('body') || '').trim()
    if (!title || !body) {
      session.flash('error', 'Duyuru başlığı ve içeriği zorunludur.')
      return response.redirect('/hr/communications')
    }
    await HrAnnouncement.create({
      title,
      body,
      category: request.input('category') || 'general',
      departmentId: Number(request.input('department_id')) || null,
      isPinned: request.input('is_pinned') === 'on' || request.input('is_pinned') === 'true',
      publishedAt: new Date().toISOString().split('T')[0],
      createdBy: auth.user?.fullName || auth.user?.email || 'İK',
      companyId: activeCompanyId ?? null,
    })
    session.flash('success', 'Duyuru yayınlandı.')
    return response.redirect('/hr/communications')
  }

  async storeRequest({ request, response, session, activeCompanyId }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const subject = (request.input('subject') || '').trim()
    if (!employeeId || !subject) {
      session.flash('error', 'Çalışan ve talep konusu zorunludur.')
      return response.redirect('/hr/communications')
    }
    await HrRequest.create({
      employeeId,
      requestType: request.input('request_type') || 'employment_letter',
      subject,
      description: request.input('description') || null,
      status: 'open',
      companyId: activeCompanyId ?? null,
    })
    session.flash('success', 'İK belge/hizmet talebi açıldı.')
    return response.redirect('/hr/communications')
  }

  async resolveRequest({ params, request, response, session, auth }: HttpContext) {
    const hrReq = await HrRequest.find(Number(params.id))
    if (hrReq) {
      hrReq.status = request.input('status') === 'rejected' ? 'rejected' : 'resolved'
      hrReq.resolutionNote = request.input('resolution_note') || 'İşlem tamamlandı.'
      hrReq.handledBy = auth.user?.fullName || auth.user?.email || 'İK'
      await hrReq.save()
      session.flash('success', 'İK talebi güncellendi.')
    }
    return response.redirect('/hr/communications')
  }

  // ── 5. DİSİPLİN & ÖDÜL KAYITLARI (/hr/discipline) ──────────────────────────
  async discipline({ view }: HttpContext) {
    const [records, employees] = await Promise.all([
      HrDisciplinaryRecord.query().preload('employee').orderBy('incident_date', 'desc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])
    return view.render('hr::discipline', { records, employees })
  }

  async storeDiscipline({ request, response, session, auth, activeCompanyId }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const title = (request.input('title') || '').trim()
    if (!employeeId || !title) {
      session.flash('error', 'Çalışan ve kayıt başlığı zorunludur.')
      return response.redirect('/hr/discipline')
    }

    const record = await HrDisciplinaryRecord.create({
      employeeId,
      recordType: request.input('record_type') || 'commendation',
      incidentDate: request.input('incident_date') || new Date().toISOString().split('T')[0],
      title,
      description: request.input('description') || null,
      actionTaken: request.input('action_taken') || null,
      issuedBy: auth.user?.fullName || auth.user?.email || 'İK',
      companyId: activeCompanyId ?? null,
    })

    await audit.log({
      module: 'hr',
      action: 'Sicil Kaydı Eklendi',
      summary: `${record.recordType}: ${record.title}`,
      entityType: 'hr_employee',
      entityId: employeeId,
    })

    session.flash('success', 'Disiplin / Ödül kaydı oluşturuldu.')
    return response.redirect('/hr/discipline')
  }
}
