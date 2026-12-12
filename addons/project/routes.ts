import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ProjectController = () => import('./controllers/project_controller.ts')
const TaskController = () => import('./controllers/task_controller.ts')
const TimesheetController = () => import('./controllers/timesheet_controller.ts')
const ProjectSettingsController = () => import('./controllers/project_settings_controller.ts')
const GanttController = () => import('./controllers/gantt_controller.ts')
const ProjectEnterpriseController = () => import('./controllers/project_enterprise_controller.ts')

export default function registerProjectRoutes() {
  // ⚙️ Proje Ayarları
  router
    .get('/settings', [ProjectSettingsController, 'index'])
    .as('project.settings')
    .use(middleware.permission('project.view'))
  router
    .post('/settings', [ProjectSettingsController, 'update'])
    .as('project.settings.update')
    .use(middleware.permission('project.create'))

  // 📊 Portföy, EVM (CPI/SPI) & Kaynak Kullanım Analitiği
  router
    .get('/analytics', [ProjectEnterpriseController, 'analytics'])
    .as('project.analytics')
    .use(middleware.permission('project.view'))

  // 🏁 Kilometre Taşları & Hak Ediş
  router
    .get('/milestones', [ProjectEnterpriseController, 'milestones'])
    .as('project.milestones')
    .use(middleware.permission('project.view'))
  router
    .post('/milestones', [ProjectEnterpriseController, 'storeMilestone'])
    .as('project.milestones.store')
    .use(middleware.permission('project.create'))
  router
    .post('/milestones/:id/status', [ProjectEnterpriseController, 'updateMilestoneStatus'])
    .as('project.milestones.status')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.create'))

  // 🛡️ Risk, Sorun & Değişiklik Kaydı (RAID)
  router
    .get('/risks', [ProjectEnterpriseController, 'risks'])
    .as('project.risks')
    .use(middleware.permission('project.view'))
  router
    .post('/risks', [ProjectEnterpriseController, 'storeRisk'])
    .as('project.risks.store')
    .use(middleware.permission('project.task.manage'))
  router
    .post('/risks/:id/status', [ProjectEnterpriseController, 'updateRiskStatus'])
    .as('project.risks.status')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))

  // 📋 Projeler Listesi (Ana Görünüm)
  router
    .get('/', [ProjectController, 'index'])
    .as('project.index')
    .use(middleware.permission('project.view'))

  // ➕ Yeni Proje
  router
    .get('/create', [ProjectController, 'create'])
    .as('project.create')
    .use(middleware.permission('project.create'))
  router
    .post('/', [ProjectController, 'store'])
    .as('project.store')
    .use(middleware.permission('project.create'))

  // 📊 Görevler & Kanban Panosu
  router
    .get('/tasks', [TaskController, 'kanban'])
    .as('project.tasks')
    .use(middleware.permission('project.view'))
  router
    .post('/tasks', [TaskController, 'store'])
    .as('project.tasks.store')
    .use(middleware.permission('project.task.manage'))
  router
    .post('/tasks/:id/stage', [TaskController, 'updateStage'])
    .as('project.tasks.stage')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))
  router
    .post('/tasks/:id/delete', [TaskController, 'destroy'])
    .as('project.tasks.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))

  // 📈 Gantt Şeması & Zaman Çizelgesi
  router
    .get('/gantt', [GanttController, 'index'])
    .as('project.gantt')
    .use(middleware.permission('project.view'))
  router
    .post('/tasks/:id/gantt', [GanttController, 'updateDates'])
    .as('project.tasks.gantt')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))

  // ⏱️ Zaman Çizelgeleri
  router
    .get('/timesheets', [TimesheetController, 'index'])
    .as('project.timesheets')
    .use(middleware.permission('project.view'))
  router
    .post('/timesheets', [TimesheetController, 'store'])
    .as('project.timesheets.store')
    .use(middleware.permission('project.task.manage'))
  router
    .post('/timesheets/invoice', [TimesheetController, 'createInvoiceFromTimesheets'])
    .as('project.timesheets.invoice')
    .use(middleware.permission('project.create'))
  router
    .post('/timesheets/:id/delete', [TimesheetController, 'destroy'])
    .as('project.timesheets.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('project.task.manage'))

  // 🔍 Proje Detay, Düzenleme & Silme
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
