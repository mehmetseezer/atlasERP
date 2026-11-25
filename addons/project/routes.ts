import router from '@adonisjs/core/services/router'

const ProjectController = () => import('./controllers/project_controller.ts')
const TaskController = () => import('./controllers/task_controller.ts')
const TimesheetController = () => import('./controllers/timesheet_controller.ts')
const ProjectSettingsController = () => import('./controllers/project_settings_controller.ts')
const GanttController = () => import('./controllers/gantt_controller.ts')

export default function registerProjectRoutes() {
  // ⚙️ Proje Ayarları
  router.get('/settings', [ProjectSettingsController, 'index']).as('project.settings')
  router.post('/settings', [ProjectSettingsController, 'update']).as('project.settings.update')

  // 📋 Projeler Listesi (Ana Görünüm)
  router.get('/', [ProjectController, 'index']).as('project.index')

  // ➕ Yeni Proje
  router.get('/create', [ProjectController, 'create']).as('project.create')
  router.post('/', [ProjectController, 'store']).as('project.store')

  // 📊 Görevler & Kanban Panosu
  router.get('/tasks', [TaskController, 'kanban']).as('project.tasks')
  router.post('/tasks', [TaskController, 'store']).as('project.tasks.store')
  router
    .post('/tasks/:id/stage', [TaskController, 'updateStage'])
    .as('project.tasks.stage')
    .where('id', router.matchers.number())
  router
    .post('/tasks/:id/delete', [TaskController, 'destroy'])
    .as('project.tasks.destroy')
    .where('id', router.matchers.number())

  // 📈 Gantt Şeması & Zaman Çizelgesi
  router.get('/gantt', [GanttController, 'index']).as('project.gantt')
  router
    .post('/tasks/:id/gantt', [GanttController, 'updateDates'])
    .as('project.tasks.gantt')
    .where('id', router.matchers.number())

  // ⏱️ Zaman Çizelgeleri (Timesheets)
  router.get('/timesheets', [TimesheetController, 'index']).as('project.timesheets')
  router.post('/timesheets', [TimesheetController, 'store']).as('project.timesheets.store')
  router
    .post('/timesheets/invoice', [TimesheetController, 'createInvoiceFromTimesheets'])
    .as('project.timesheets.invoice')
  router
    .post('/timesheets/:id/delete', [TimesheetController, 'destroy'])
    .as('project.timesheets.destroy')
    .where('id', router.matchers.number())

  // 🔍 Proje Detay, Düzenleme & Silme
  router
    .get('/:id', [ProjectController, 'show'])
    .as('project.show')
    .where('id', router.matchers.number())
  router
    .get('/:id/edit', [ProjectController, 'edit'])
    .as('project.edit')
    .where('id', router.matchers.number())
  router
    .post('/:id', [ProjectController, 'update'])
    .as('project.update')
    .where('id', router.matchers.number())
  router
    .post('/:id/delete', [ProjectController, 'destroy'])
    .as('project.destroy')
    .where('id', router.matchers.number())
}
