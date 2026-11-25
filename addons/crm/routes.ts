import router from '@adonisjs/core/services/router'

const CrmLeadController = () => import('./controllers/crm_lead_controller.ts')
const CrmSettingsController = () => import('./controllers/crm_settings_controller.ts')

export default function crmRoutes() {
  // ⚙️ CRM Ayarları
  router.get('/settings', [CrmSettingsController, 'index']).as('crm.settings')
  router.post('/settings', [CrmSettingsController, 'update']).as('crm.settings.update')

  // 📊 Kanban Satış Hunisi (Ana Görünüm)
  router.get('/', [CrmLeadController, 'pipeline']).as('crm.pipeline')

  // 📋 Liste Görünümü
  router.get('/list', [CrmLeadController, 'index']).as('crm.index')

  // ➕ Yeni Fırsat
  router.get('/create', [CrmLeadController, 'create']).as('crm.create')
  router.post('/', [CrmLeadController, 'store']).as('crm.store')

  // 🔍 Fırsat Detayı, Aşama Değişimi & Siparişe Dönüştürme
  router
    .get('/:id', [CrmLeadController, 'show'])
    .as('crm.show')
    .where('id', router.matchers.number())
  router
    .post('/:id/stage', [CrmLeadController, 'updateStage'])
    .as('crm.stage')
    .where('id', router.matchers.number())
  router
    .post('/:id/convert', [CrmLeadController, 'convertToSales'])
    .as('crm.convert')
    .where('id', router.matchers.number())
  router
    .post('/:id/delete', [CrmLeadController, 'destroy'])
    .as('crm.destroy')
    .where('id', router.matchers.number())
}
