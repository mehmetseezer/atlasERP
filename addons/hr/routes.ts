import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const HrController = () => import('./controllers/hr_controller.ts')
const HrLeaveController = () => import('./controllers/hr_leave_controller.ts')
const HrDepartmentController = () => import('./controllers/hr_department_controller.ts')
const HrExpenseController = () => import('./controllers/hr_expense_controller.ts')
const HrRecruitmentController = () => import('./controllers/hr_recruitment_controller.ts')
const HrPayrollController = () => import('./controllers/hr_payroll_controller.ts')
const HrSettingsController = () => import('./controllers/hr_settings_controller.ts')
const HrOperationsController = () => import('./controllers/hr_operations_controller.ts')
const HrWorkforceController = () => import('./controllers/hr_workforce_controller.ts')
const HrCompensationController = () => import('./controllers/hr_compensation_controller.ts')
const HrTalentCultureController = () => import('./controllers/hr_talent_culture_controller.ts')
const HrAnalyticsController = () => import('./controllers/hr_analytics_controller.ts')

export default function hrRoutes() {
  // ⚙️ İK Ayarları
  router
    .get('/settings', [HrSettingsController, 'index'])
    .as('hr.settings')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/settings', [HrSettingsController, 'update'])
    .as('hr.settings.update')
    .use(middleware.permission('hr.employee.manage'))

  // 👥 Çalışanlar & Rehber (Ana Görünüm)
  router
    .get('/', [HrController, 'index'])
    .as('hr.overview')
    .use(middleware.permission('hr.employee.view'))
  router
    .get('/employees/create', [HrController, 'create'])
    .as('hr.employees.create')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/employees', [HrController, 'store'])
    .as('hr.employees.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .get('/employees/:id', [HrController, 'show'])
    .as('hr.employees.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/employees/:id', [HrController, 'update'])
    .as('hr.employees.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/employees/:id/delete', [HrController, 'destroy'])
    .as('hr.employees.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))

  // 🏖️ İzin Yönetimi
  router
    .get('/leaves', [HrLeaveController, 'index'])
    .as('hr.leaves.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .get('/leaves/create', [HrLeaveController, 'create'])
    .as('hr.leaves.create')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/leaves', [HrLeaveController, 'store'])
    .as('hr.leaves.store')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/leaves/:id/approve', [HrLeaveController, 'approve'])
    .as('hr.leaves.approve')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.leave.approve'))
  router
    .post('/leaves/:id/reject', [HrLeaveController, 'reject'])
    .as('hr.leaves.reject')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.leave.approve'))

  // 💸 Personel Masrafları (Expenses)
  router
    .get('/expenses', [HrExpenseController, 'index'])
    .as('hr.expenses.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/expenses', [HrExpenseController, 'store'])
    .as('hr.expenses.store')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/expenses/:id/approve', [HrExpenseController, 'approve'])
    .as('hr.expenses.approve')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/expenses/:id/reject', [HrExpenseController, 'reject'])
    .as('hr.expenses.reject')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/expenses/:id/reinvoice', [HrExpenseController, 'reinvoice'])
    .as('hr.expenses.reinvoice')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/expenses/:id/pay', [HrExpenseController, 'pay'])
    .as('hr.expenses.pay')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.payroll.compute'))
  router
    .post('/expenses/:id/delete', [HrExpenseController, 'destroy'])
    .as('hr.expenses.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))

  // 💰 Maaş & Bordro Yönetimi (Payroll)
  router
    .get('/payroll', [HrPayrollController, 'index'])
    .as('hr.payroll.index')
    .use(middleware.permission('hr.payroll.compute'))
  router
    .post('/payroll/generate', [HrPayrollController, 'generateBatch'])
    .as('hr.payroll.generate')
    .use(middleware.permission('hr.payroll.compute'))
  router
    .post('/payroll/store', [HrPayrollController, 'storeSingle'])
    .as('hr.payroll.store')
    .use(middleware.permission('hr.payroll.compute'))
  router
    .get('/payroll/:id', [HrPayrollController, 'show'])
    .as('hr.payroll.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.payroll.compute'))
  router
    .post('/payroll/:id/confirm', [HrPayrollController, 'confirm'])
    .as('hr.payroll.confirm')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.payroll.compute'))
  router
    .post('/payroll/:id/pay', [HrPayrollController, 'pay'])
    .as('hr.payroll.pay')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.payroll.compute'))
  router
    .post('/payroll/:id/post-accounting', [HrPayrollController, 'postToAccounting'])
    .as('hr.payroll.post_accounting')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.payroll.compute'))

  // 🎯 İşe Alım & Aday Takip Sistemi (Recruitment)
  router
    .get('/recruitment', [HrRecruitmentController, 'jobs'])
    .as('hr.recruitment.jobs')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/recruitment/jobs', [HrRecruitmentController, 'storeJob'])
    .as('hr.recruitment.jobs.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .get('/recruitment/applicants', [HrRecruitmentController, 'applicants'])
    .as('hr.recruitment.applicants')
    .use(middleware.permission('hr.employee.view'))
  router
    .get('/recruitment/kanban', [HrRecruitmentController, 'applicants'])
    .as('hr.recruitment.kanban')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/recruitment/applicants', [HrRecruitmentController, 'storeApplicant'])
    .as('hr.recruitment.applicants.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/recruitment/applicants/:id/stage', [HrRecruitmentController, 'updateStage'])
    .as('hr.recruitment.applicants.stage')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/recruitment/applicants/:id/hire', [HrRecruitmentController, 'hire'])
    .as('hr.recruitment.applicants.hire')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/recruitment/applicants/:id/convert', [HrRecruitmentController, 'hire'])
    .as('hr.recruitment.applicants.convert')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))

  // 🏢 Departmanlar
  router
    .get('/departments', [HrDepartmentController, 'index'])
    .as('hr.departments.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/departments', [HrDepartmentController, 'store'])
    .as('hr.departments.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/departments/:id/delete', [HrDepartmentController, 'destroy'])
    .as('hr.departments.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))

  // ⏱️ Puantaj & Devam Takibi (Attendance)
  router
    .get('/attendance', [HrOperationsController, 'attendance'])
    .as('hr.attendance.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/attendance', [HrOperationsController, 'storeAttendance'])
    .as('hr.attendance.store')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/attendance/:id/checkout', [HrOperationsController, 'checkOut'])
    .as('hr.attendance.checkout')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.view'))

  // 🌳 Organizasyon Şeması (Org Chart)
  router
    .get('/org-chart', [HrOperationsController, 'orgChart'])
    .as('hr.org_chart')
    .use(middleware.permission('hr.employee.view'))

  // 💻 Zimmet Yönetimi (Assets)
  router
    .get('/assets', [HrOperationsController, 'assets'])
    .as('hr.assets.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/assets', [HrOperationsController, 'storeAsset'])
    .as('hr.assets.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/assets/:id/return', [HrOperationsController, 'returnAsset'])
    .as('hr.assets.return')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))

  // 🏆 Performans Değerlendirme (Appraisals)
  router
    .get('/appraisals', [HrOperationsController, 'appraisals'])
    .as('hr.appraisals.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/appraisals', [HrOperationsController, 'storeAppraisal'])
    .as('hr.appraisals.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/appraisals/:id/complete', [HrOperationsController, 'completeAppraisal'])
    .as('hr.appraisals.complete')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))

  // ✅ Onboarding & Offboarding Checklists
  router
    .post('/employees/:id/checklists', [HrOperationsController, 'generateChecklist'])
    .as('hr.checklists.generate')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/checklists/:id/toggle', [HrOperationsController, 'toggleChecklist'])
    .as('hr.checklists.toggle')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))

  // 📜 360° Çalışan Sözleşmeleri & Dijital Özlük Belgeleri
  router
    .post('/employees/:id/contracts', [HrController, 'storeContract'])
    .as('hr.employees.contracts.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/employees/:id/documents', [HrController, 'storeDocument'])
    .as('hr.employees.documents.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/employees/:id/documents/:docId/delete', [HrController, 'destroyDocument'])
    .as('hr.employees.documents.destroy')
    .where('id', router.matchers.number())
    .where('docId', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))

  // 🙋 Çalışan Self-Servis Portalı (ESS)
  router
    .get('/me', [HrWorkforceController, 'ess'])
    .as('hr.ess')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/me/link-self', [HrWorkforceController, 'essLinkSelf'])
    .as('hr.ess.link_self')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/me/checkin', [HrWorkforceController, 'essCheckIn'])
    .as('hr.ess.checkin')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/me/checkout/:id', [HrWorkforceController, 'essCheckOut'])
    .as('hr.ess.checkout')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.view'))

  // 📆 Vardiyalar & Resmi Tatil Takvimi
  router
    .get('/shifts', [HrWorkforceController, 'shifts'])
    .as('hr.shifts.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/shifts', [HrWorkforceController, 'storeShift'])
    .as('hr.shifts.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/shifts/assign', [HrWorkforceController, 'assignShift'])
    .as('hr.shifts.assign')
    .use(middleware.permission('hr.employee.manage'))
  router
    .get('/holidays', [HrWorkforceController, 'holidays'])
    .as('hr.holidays.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/holidays', [HrWorkforceController, 'storeHoliday'])
    .as('hr.holidays.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/holidays/:id/delete', [HrWorkforceController, 'destroyHoliday'])
    .as('hr.holidays.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))

  // 💵 Avanslar, Yan Haklar, Banka Ödeme Listesi & Yazdırılabilir Bordro
  router
    .get('/advances', [HrCompensationController, 'advances'])
    .as('hr.advances.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/advances', [HrCompensationController, 'storeAdvance'])
    .as('hr.advances.store')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/advances/:id/approve', [HrCompensationController, 'approveAdvance'])
    .as('hr.advances.approve')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.payroll.compute'))
  router
    .post('/advances/:id/reject', [HrCompensationController, 'rejectAdvance'])
    .as('hr.advances.reject')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.payroll.compute'))
  router
    .get('/benefits', [HrCompensationController, 'benefits'])
    .as('hr.benefits.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/benefits', [HrCompensationController, 'storeBenefit'])
    .as('hr.benefits.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/benefits/:id/toggle', [HrCompensationController, 'toggleBenefit'])
    .as('hr.benefits.toggle')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .get('/payroll/bank-export', [HrCompensationController, 'exportBankPaymentList'])
    .as('hr.payroll.bank_export')
    .use(middleware.permission('hr.payroll.compute'))
  router
    .get('/payroll/:id/print', [HrCompensationController, 'printPayslip'])
    .as('hr.payroll.print')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.view'))

  // 🎓 Eğitim (LMS), Yetkinlikler, OKR Hedefleri, Duyurular, Talepler & Disiplin
  router
    .get('/trainings', [HrTalentCultureController, 'trainings'])
    .as('hr.trainings.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/trainings', [HrTalentCultureController, 'storeTraining'])
    .as('hr.trainings.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/trainings/enroll', [HrTalentCultureController, 'enrollTraining'])
    .as('hr.trainings.enroll')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/trainings/enrollments/:id/complete', [HrTalentCultureController, 'completeEnrollment'])
    .as('hr.trainings.complete')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .get('/skills', [HrTalentCultureController, 'skills'])
    .as('hr.skills.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/skills', [HrTalentCultureController, 'storeSkill'])
    .as('hr.skills.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/skills/assign', [HrTalentCultureController, 'assignSkill'])
    .as('hr.skills.assign')
    .use(middleware.permission('hr.employee.manage'))
  router
    .get('/goals', [HrTalentCultureController, 'goals'])
    .as('hr.goals.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/goals', [HrTalentCultureController, 'storeGoal'])
    .as('hr.goals.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/goals/:id/progress', [HrTalentCultureController, 'updateGoalProgress'])
    .as('hr.goals.progress')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.view'))
  router
    .get('/communications', [HrTalentCultureController, 'communications'])
    .as('hr.communications.index')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/announcements', [HrTalentCultureController, 'storeAnnouncement'])
    .as('hr.announcements.store')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/requests', [HrTalentCultureController, 'storeRequest'])
    .as('hr.requests.store')
    .use(middleware.permission('hr.employee.view'))
  router
    .post('/requests/:id/resolve', [HrTalentCultureController, 'resolveRequest'])
    .as('hr.requests.resolve')
    .where('id', router.matchers.number())
    .use(middleware.permission('hr.employee.manage'))
  router
    .get('/discipline', [HrTalentCultureController, 'discipline'])
    .as('hr.discipline.index')
    .use(middleware.permission('hr.employee.manage'))
  router
    .post('/discipline', [HrTalentCultureController, 'storeDiscipline'])
    .as('hr.discipline.store')
    .use(middleware.permission('hr.employee.manage'))

  // 📊 Yönetici İK Analitik Kokpiti
  router
    .get('/analytics', [HrAnalyticsController, 'index'])
    .as('hr.analytics')
    .use(middleware.permission('hr.employee.view'))
}
