import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ProjectController = () => import('./controllers/project_controller.ts')
const ProjectSettingsController = () => import('./controllers/project_settings_controller.ts')
const ProjectOperationsController = () => import('./controllers/project_operations_controller.ts')

export default function registerProjectRoutes() {
  // ── 1. Çalışma Alanım (My Work) ──────────────────────────────────────────────
  router
    .get('/', [ProjectOperationsController, 'dashboard'])
    .as('project.dashboard')
    .use(middleware.permission('project.view'))

  router
    .get('/time-entries', [ProjectOperationsController, 'timeEntries'])
    .as('project.time_entries')
    .use(middleware.permission('project.view'))
  router
    .post('/time-entries', [ProjectOperationsController, 'storeTimeEntry'])
    .as('project.time_entries.store')
    .use(middleware.permission('project.task.manage'))
  router
    .post('/time-entries/:id/delete', [ProjectOperationsController, 'destroyTimeEntry'])
    .as('project.time_entries.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))

  router
    .get('/expenses', [ProjectOperationsController, 'expenses'])
    .as('project.expenses')
    .use(middleware.permission('project.view'))
  router
    .post('/expenses', [ProjectOperationsController, 'storeExpense'])
    .as('project.expenses.store')
    .use(middleware.permission('project.task.manage'))

  router
    .get('/approvals', [ProjectOperationsController, 'approvals'])
    .as('project.approvals')
    .use(middleware.permission('project.create'))
  router
    .post('/approvals/:kind/:id', [ProjectOperationsController, 'decideApproval'])
    .as('project.approvals.decide')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  // ── 2. Projeler & Teslimat (Projects & Resources) ────────────────────────────
  router
    .get('/projects', [ProjectController, 'index'])
    .as('project.index')
    .use(middleware.permission('project.view'))

  router
    .get('/create', [ProjectController, 'create'])
    .as('project.create')
    .use(middleware.permission('project.create'))
  router
    .post('/', [ProjectController, 'store'])
    .as('project.store')
    .use(middleware.permission('project.create'))

  router
    .get('/resources', [ProjectOperationsController, 'resources'])
    .as('project.resources')
    .use(middleware.permission('project.view'))
  router
    .post('/resources', [ProjectOperationsController, 'storeResourceBooking'])
    .as('project.resources.store')
    .use(middleware.permission('project.create'))

  router
    .get('/risks', [ProjectOperationsController, 'risks'])
    .as('project.risks')
    .use(middleware.permission('project.view'))
  router
    .post('/risks', [ProjectOperationsController, 'storeRisk'])
    .as('project.risks.store')
    .use(middleware.permission('project.task.manage'))
  router
    .post('/risks/:id/status', [ProjectOperationsController, 'updateRiskStatus'])
    .as('project.risks.status')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))

  // ── 3. Sözleşme & Faturalama (Contracts & Actuals) ───────────────────────────
  router
    .get('/contracts', [ProjectOperationsController, 'contracts'])
    .as('project.contracts')
    .use(middleware.permission('project.view'))
  router
    .post('/contracts', [ProjectOperationsController, 'storeContract'])
    .as('project.contracts.store')
    .use(middleware.permission('project.create'))
  router
    .post('/milestones', [ProjectOperationsController, 'storeMilestone'])
    .as('project.milestones.store')
    .use(middleware.permission('project.create'))
  router
    .post('/milestones/:id/status', [ProjectOperationsController, 'updateMilestoneStatus'])
    .as('project.milestones.status')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  router
    .get('/actuals', [ProjectOperationsController, 'actuals'])
    .as('project.actuals')
    .use(middleware.permission('project.view'))
  router
    .post('/actuals/proforma', [ProjectOperationsController, 'generateProforma'])
    .as('project.actuals.proforma')
    .use(middleware.permission('project.create'))

  // ── 4. WBS Görev İşlemleri (360° Proje İçinden) ──────────────────────────────
  router
    .post('/tasks', [ProjectOperationsController, 'storeWbsTask'])
    .as('project.tasks.store')
    .use(middleware.permission('project.task.manage'))
  router
    .post('/tasks/:id/stage', [ProjectOperationsController, 'updateWbsTaskStage'])
    .as('project.tasks.stage')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))
  router
    .post('/tasks/:id/delete', [ProjectOperationsController, 'destroyWbsTask'])
    .as('project.tasks.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))

  // ── 5. Proje Parametreleri ───────────────────────────────────────────────────
  router
    .get('/settings', [ProjectSettingsController, 'index'])
    .as('project.settings')
    .use(middleware.permission('project.view'))
  router
    .post('/settings', [ProjectSettingsController, 'update'])
    .as('project.settings.update')
    .use(middleware.permission('project.create'))

  // ── 6. 360° Proje Çalışma Alanı (/:id) ───────────────────────────────────────
  router
    .get('/:id', [ProjectController, 'show'])
    .as('project.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.view'))
  router
    .get('/:id/edit', [ProjectController, 'edit'])
    .as('project.edit')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))
  router
    .post('/:id', [ProjectController, 'update'])
    .as('project.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))
  router
    .post('/:id/delete', [ProjectController, 'destroy'])
    .as('project.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))
}
