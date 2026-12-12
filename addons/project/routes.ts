import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ProjectController = () => import('./controllers/project_controller.ts')
const ProjectSettingsController = () => import('./controllers/project_settings_controller.ts')
const ProjectOperationsController = () => import('./controllers/project_operations_controller.ts')
const ProjectPlanningController = () => import('./controllers/project_planning_controller.ts')
const ProjectD365ParityController = () => import('./controllers/project_d365_parity_controller.ts')

export default function registerProjectRoutes() {
  // ── 1. Çalışma Alanım (Overview, Time, Expenses, Approvals) ──────────────────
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

  router
    .get('/materials', [ProjectD365ParityController, 'materials'])
    .as('project.materials')
    .use(middleware.permission('project.view'))
  router
    .post('/materials', [ProjectD365ParityController, 'storeMaterial'])
    .as('project.materials.store')
    .use(middleware.permission('project.task.manage'))
  router
    .post('/materials/:id/decide', [ProjectD365ParityController, 'decideMaterial'])
    .as('project.materials.decide')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  router
    .get('/subcontracts', [ProjectD365ParityController, 'subcontracts'])
    .as('project.subcontracts')
    .use(middleware.permission('project.view'))
  router
    .post('/subcontracts', [ProjectD365ParityController, 'storeSubcontract'])
    .as('project.subcontracts.store')
    .use(middleware.permission('project.create'))
  router
    .post('/subcontracts/:id/status', [ProjectD365ParityController, 'updateSubcontractStatus'])
    .as('project.subcontracts.status')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  router
    .get('/resource-requests', [ProjectD365ParityController, 'resourceRequests'])
    .as('project.resource_requests')
    .use(middleware.permission('project.view'))
  router
    .post('/resource-requests', [ProjectD365ParityController, 'storeResourceRequest'])
    .as('project.resource_requests.store')
    .use(middleware.permission('project.create'))
  router
    .post('/resource-requests/:id/fulfill', [ProjectD365ParityController, 'fulfillResourceRequest'])
    .as('project.resource_requests.fulfill')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  router
    .get('/quotes', [ProjectD365ParityController, 'quotes'])
    .as('project.quotes')
    .use(middleware.permission('project.view'))
  router
    .post('/quotes', [ProjectD365ParityController, 'storeQuote'])
    .as('project.quotes.store')
    .use(middleware.permission('project.create'))
  router
    .post('/quotes/:id/decide', [ProjectD365ParityController, 'decideQuote'])
    .as('project.quotes.decide')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  router
    .get('/billing-backlog', [ProjectD365ParityController, 'billingBacklog'])
    .as('project.billing_backlog')
    .use(middleware.permission('project.view'))
  router
    .post('/billing-backlog/:id/update', [ProjectD365ParityController, 'updateActualBilling'])
    .as('project.billing_backlog.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  router
    .get('/invoices', [ProjectD365ParityController, 'invoices'])
    .as('project.invoices')
    .use(middleware.permission('project.view'))
  router
    .post('/invoices/generate', [ProjectD365ParityController, 'createProformaInvoice'])
    .as('project.invoices.generate')
    .use(middleware.permission('project.create'))
  router
    .post('/invoices/:id/confirm', [ProjectD365ParityController, 'confirmProformaInvoice'])
    .as('project.invoices.confirm')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  // ── 2. Portföy, WBS/CPM Planlama & Kaynaklar ─────────────────────────────────
  router
    .get('/projects', [ProjectController, 'index'])
    .as('project.index')
    .use(middleware.permission('project.view'))

  router
    .get('/programs', [ProjectPlanningController, 'programs'])
    .as('project.programs')
    .use(middleware.permission('project.view'))
  router
    .post('/programs', [ProjectPlanningController, 'storeProgram'])
    .as('project.programs.store')
    .use(middleware.permission('project.create'))
  router
    .post('/templates', [ProjectPlanningController, 'storeTemplate'])
    .as('project.templates.store')
    .use(middleware.permission('project.create'))
  router
    .post('/templates/:id/instantiate', [ProjectPlanningController, 'instantiateTemplate'])
    .as('project.templates.instantiate')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  router
    .get('/planning', [ProjectPlanningController, 'planning'])
    .as('project.planning')
    .use(middleware.permission('project.view'))
  router
    .post('/planning/dependencies', [ProjectPlanningController, 'storeDependency'])
    .as('project.planning.dependencies.store')
    .use(middleware.permission('project.task.manage'))
  router
    .post('/planning/dependencies/:id/delete', [ProjectPlanningController, 'destroyDependency'])
    .as('project.planning.dependencies.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))
  router
    .post('/planning/baselines', [ProjectPlanningController, 'storeBaseline'])
    .as('project.planning.baselines.store')
    .use(middleware.permission('project.create'))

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

  // ── 3. Sözleşme, Faturalama & Yönetici Analitiği ─────────────────────────────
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

  router
    .get('/analytics', [ProjectPlanningController, 'analytics'])
    .as('project.analytics')
    .use(middleware.permission('project.view'))

  // ── 4. REST JSON API Endpoints ───────────────────────────────────────────────
  router
    .get('/api/projects/:id/wbs', [ProjectPlanningController, 'apiProjectWbs'])
    .as('project.api.wbs')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.view'))
  router
    .get('/api/analytics', [ProjectPlanningController, 'apiPortfolioAnalytics'])
    .as('project.api.analytics')
    .use(middleware.permission('project.view'))

  // ── 5. WBS Görev & Yaşam Döngüsü İşlemleri ───────────────────────────────────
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
  router
    .post('/:id/lifecycle', [ProjectPlanningController, 'transitionLifecycle'])
    .as('project.lifecycle')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))
  router
    .post('/:id/status', [ProjectController, 'updateStatus'])
    .as('project.status')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))
  router
    .post('/:id/comments', [ProjectController, 'storeComment'])
    .as('project.comments.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.view'))
  router
    .post('/comments/:commentId/delete', [ProjectController, 'destroyComment'])
    .as('project.comments.destroy')
    .where('commentId', router.matchers.number())
    .use(middleware.permission('project.view'))

  // ── 6. Proje Parametreleri ───────────────────────────────────────────────────
  router
    .get('/settings', [ProjectSettingsController, 'index'])
    .as('project.settings')
    .use(middleware.permission('project.view'))
  router
    .post('/settings', [ProjectSettingsController, 'update'])
    .as('project.settings.update')
    .use(middleware.permission('project.create'))
  router
    .post('/settings/price-roles', [ProjectD365ParityController, 'storePriceRole'])
    .as('project.settings.price_roles.store')
    .use(middleware.permission('project.create'))
  router
    .post('/settings/price-roles/:id/delete', [ProjectD365ParityController, 'destroyPriceRole'])
    .as('project.settings.price_roles.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  // ── 7. 360° Proje Çalışma Alanı (/:id) ───────────────────────────────────────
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
