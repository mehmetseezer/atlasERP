import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const CrmLeadController = () => import('./controllers/crm_lead_controller.ts')
const CrmSettingsController = () => import('./controllers/crm_settings_controller.ts')

export default function crmRoutes() {
  // ⚙️ CRM Ayarları
  router
    .get('/settings', [CrmSettingsController, 'index'])
    .as('crm.settings')
    .use(middleware.permission('crm.lead.view'))
  router
    .post('/settings', [CrmSettingsController, 'update'])
    .as('crm.settings.update')
    .use(middleware.permission('crm.lead.convert'))

  // 📊 Kanban Satış Hunisi (Ana Görünüm)
  router
    .get('/', [CrmLeadController, 'pipeline'])
    .as('crm.pipeline')
    .use(middleware.permission('crm.lead.view'))

  // 📋 Liste Görünümü (DataGrid)
  router
    .get('/list', [CrmLeadController, 'index'])
    .as('crm.index')
    .use(middleware.permission('crm.lead.view'))

  // 📈 Satış Tahmini & Analitik
  router
    .get('/forecast', [CrmLeadController, 'forecast'])
    .as('crm.forecast')
    .use(middleware.permission('crm.lead.view'))

  // ➕ Yeni Fırsat
  router
    .get('/create', [CrmLeadController, 'create'])
    .as('crm.create')
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/', [CrmLeadController, 'store'])
    .as('crm.store')
    .use(middleware.permission('crm.lead.create'))

  // 🔍 Fırsat Detayı, Düzenleme, Aşama, Aktiviteler & Dönüştürme
  router
    .get('/:id', [CrmLeadController, 'show'])
    .as('crm.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.view'))
  router
    .post('/:id', [CrmLeadController, 'update'])
    .as('crm.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/stage', [CrmLeadController, 'updateStage'])
    .as('crm.stage')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/auto-assign', [CrmLeadController, 'autoAssign'])
    .as('crm.auto_assign')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/activities', [CrmLeadController, 'storeActivity'])
    .as('crm.activities.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/activities/:activityId/toggle', [CrmLeadController, 'toggleActivity'])
    .as('crm.activities.toggle')
    .where('id', router.matchers.number())
    .where('activityId', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/activities/:activityId/delete', [CrmLeadController, 'destroyActivity'])
    .as('crm.activities.destroy')
    .where('id', router.matchers.number())
    .where('activityId', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/convert', [CrmLeadController, 'convertToSales'])
    .as('crm.convert')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.convert'))
  router
    .post('/:id/delete', [CrmLeadController, 'destroy'])
    .as('crm.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.convert'))
}
