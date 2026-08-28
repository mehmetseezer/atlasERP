import router from '@adonisjs/core/services/router'

const CrmLeadController = () => import('./controllers/crm_lead_controller.ts')

export default function crmRoutes() {
  // 📊 Kanban Satış Hunisi (Ana Görünüm)
  router.get('/', [CrmLeadController, 'pipeline']).as('crm.pipeline')

  // 📋 Liste Görünümü
  router.get('/list', [CrmLeadController, 'index']).as('crm.index')

  // ➕ Yeni Fırsat
  router.get('/create', [CrmLeadController, 'create']).as('crm.create')
  router.post('/', [CrmLeadController, 'store']).as('crm.store')

  // 🔍 Fırsat Detayı, Aşama Değişimi & Siparişe Dönüştürme
  router.get('/:id', [CrmLeadController, 'show']).as('crm.show')
  router.post('/:id/stage', [CrmLeadController, 'updateStage']).as('crm.stage')
  router.post('/:id/convert', [CrmLeadController, 'convertToSales']).as('crm.convert')
  router.post('/:id/delete', [CrmLeadController, 'destroy']).as('crm.destroy')
}
