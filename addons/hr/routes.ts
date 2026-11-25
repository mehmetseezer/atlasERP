import router from '@adonisjs/core/services/router'

const HrController = () => import('./controllers/hr_controller.ts')
const HrLeaveController = () => import('./controllers/hr_leave_controller.ts')
const HrDepartmentController = () => import('./controllers/hr_department_controller.ts')
const HrExpenseController = () => import('./controllers/hr_expense_controller.ts')
const HrRecruitmentController = () => import('./controllers/hr_recruitment_controller.ts')
const HrPayrollController = () => import('./controllers/hr_payroll_controller.ts')
const HrSettingsController = () => import('./controllers/hr_settings_controller.ts')

export default function hrRoutes() {
  // ⚙️ İK Ayarları
  router.get('/settings', [HrSettingsController, 'index']).as('hr.settings')
  router.post('/settings', [HrSettingsController, 'update']).as('hr.settings.update')

  // 👥 Çalışanlar & Rehber (Ana Görünüm)
  router.get('/', [HrController, 'index']).as('hr.overview')
  router.get('/employees/create', [HrController, 'create']).as('hr.employees.create')
  router.post('/employees', [HrController, 'store']).as('hr.employees.store')
  router
    .get('/employees/:id', [HrController, 'show'])
    .as('hr.employees.show')
    .where('id', router.matchers.number())
  router
    .post('/employees/:id', [HrController, 'update'])
    .as('hr.employees.update')
    .where('id', router.matchers.number())
  router
    .post('/employees/:id/delete', [HrController, 'destroy'])
    .as('hr.employees.destroy')
    .where('id', router.matchers.number())

  // 🏖️ İzin Yönetimi
  router.get('/leaves', [HrLeaveController, 'index']).as('hr.leaves.index')
  router.get('/leaves/create', [HrLeaveController, 'create']).as('hr.leaves.create')
  router.post('/leaves', [HrLeaveController, 'store']).as('hr.leaves.store')
  router
    .post('/leaves/:id/approve', [HrLeaveController, 'approve'])
    .as('hr.leaves.approve')
    .where('id', router.matchers.number())
  router
    .post('/leaves/:id/reject', [HrLeaveController, 'reject'])
    .as('hr.leaves.reject')
    .where('id', router.matchers.number())

  // 💸 Personel Masrafları (Expenses)
  router.get('/expenses', [HrExpenseController, 'index']).as('hr.expenses.index')
  router.post('/expenses', [HrExpenseController, 'store']).as('hr.expenses.store')
  router
    .post('/expenses/:id/approve', [HrExpenseController, 'approve'])
    .as('hr.expenses.approve')
    .where('id', router.matchers.number())
  router
    .post('/expenses/:id/pay', [HrExpenseController, 'pay'])
    .as('hr.expenses.pay')
    .where('id', router.matchers.number())
  router
    .post('/expenses/:id/delete', [HrExpenseController, 'destroy'])
    .as('hr.expenses.destroy')
    .where('id', router.matchers.number())

  // 💰 Maaş & Bordro Yönetimi (Payroll)
  router.get('/payroll', [HrPayrollController, 'index']).as('hr.payroll.index')
  router.post('/payroll/generate', [HrPayrollController, 'generateBatch']).as('hr.payroll.generate')
  router.post('/payroll/store', [HrPayrollController, 'storeSingle']).as('hr.payroll.store')
  router
    .get('/payroll/:id', [HrPayrollController, 'show'])
    .as('hr.payroll.show')
    .where('id', router.matchers.number())
  router
    .post('/payroll/:id/confirm', [HrPayrollController, 'confirm'])
    .as('hr.payroll.confirm')
    .where('id', router.matchers.number())
  router
    .post('/payroll/:id/pay', [HrPayrollController, 'pay'])
    .as('hr.payroll.pay')
    .where('id', router.matchers.number())
  router
    .post('/payroll/:id/post-accounting', [HrPayrollController, 'postToAccounting'])
    .as('hr.payroll.post_accounting')
    .where('id', router.matchers.number())

  // 🎯 İşe Alım & Aday Takip Sistemi (Recruitment)
  router.get('/recruitment', [HrRecruitmentController, 'jobs']).as('hr.recruitment.jobs')
  router
    .post('/recruitment/jobs', [HrRecruitmentController, 'storeJob'])
    .as('hr.recruitment.jobs.store')
  router
    .get('/recruitment/applicants', [HrRecruitmentController, 'applicants'])
    .as('hr.recruitment.applicants')
  router
    .get('/recruitment/kanban', [HrRecruitmentController, 'applicants'])
    .as('hr.recruitment.kanban')
  router
    .post('/recruitment/applicants', [HrRecruitmentController, 'storeApplicant'])
    .as('hr.recruitment.applicants.store')
  router
    .post('/recruitment/applicants/:id/stage', [HrRecruitmentController, 'updateStage'])
    .as('hr.recruitment.applicants.stage')
    .where('id', router.matchers.number())
  router
    .post('/recruitment/applicants/:id/hire', [HrRecruitmentController, 'hire'])
    .as('hr.recruitment.applicants.hire')
    .where('id', router.matchers.number())
  router
    .post('/recruitment/applicants/:id/convert', [HrRecruitmentController, 'hire'])
    .as('hr.recruitment.applicants.convert')
    .where('id', router.matchers.number())

  // 🏢 Departmanlar
  router.get('/departments', [HrDepartmentController, 'index']).as('hr.departments.index')
  router.post('/departments', [HrDepartmentController, 'store']).as('hr.departments.store')
  router
    .post('/departments/:id/delete', [HrDepartmentController, 'destroy'])
    .as('hr.departments.destroy')
    .where('id', router.matchers.number())
}
