import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const CrmPipelineController = () => import('./controllers/crm_pipeline_controller.ts')
const CrmOpportunityController = () => import('./controllers/crm_opportunity_controller.ts')
const CrmAnalyticsController = () => import('./controllers/crm_analytics_controller.ts')
const CrmSettingsController = () => import('./controllers/crm_settings_controller.ts')
const CrmWorkspaceController = () => import('./controllers/crm_workspace_controller.ts')

export default function crmRoutes() {
  // ⚙️ Yapılandırma: Satış Ekipleri & CRM Ayarları
  router
    .get('/teams', [CrmWorkspaceController, 'teams'])
    .as('crm.teams')
    .use(middleware.permission('crm.lead.view'))
  router
    .post('/teams', [CrmWorkspaceController, 'storeTeam'])
    .as('crm.teams.store')
    .use(middleware.permission('crm.lead.convert'))
  router
    .post('/teams/:id/delete', [CrmWorkspaceController, 'destroyTeam'])
    .as('crm.teams.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.convert'))

  router
    .get('/settings', [CrmSettingsController, 'index'])
    .as('crm.settings')
    .use(middleware.permission('crm.lead.view'))
  router
    .post('/settings', [CrmSettingsController, 'update'])
    .as('crm.settings.update')
    .use(middleware.permission('crm.lead.convert'))
  router
    .post('/settings/stages', [CrmSettingsController, 'storeStage'])
    .as('crm.settings.stages.store')
    .use(middleware.permission('crm.lead.convert'))
  router
    .post('/settings/stages/:id/delete', [CrmSettingsController, 'destroyStage'])
    .as('crm.settings.stages.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.convert'))
  router
    .post('/settings/lost-reasons', [CrmSettingsController, 'storeLostReason'])
    .as('crm.settings.lost_reasons.store')
    .use(middleware.permission('crm.lead.convert'))
  router
    .post('/settings/lost-reasons/:id/delete', [CrmSettingsController, 'destroyLostReason'])
    .as('crm.settings.lost_reasons.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.convert'))

  // 📥 Aday Müşteriler (Leads Inbox) & Aktivitelerim
  router
    .get('/leads', [CrmWorkspaceController, 'leads'])
    .as('crm.leads')
    .use(middleware.permission('crm.lead.view'))
  router
    .post('/leads', [CrmWorkspaceController, 'storeLead'])
    .as('crm.leads.store')
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/leads/import', [CrmWorkspaceController, 'importCsvLeads'])
    .as('crm.leads.import')
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/web-lead', [CrmWorkspaceController, 'webLeadWebhook'])
    .as('crm.web_lead')
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/leads/:id/qualify', [CrmWorkspaceController, 'qualifyLead'])
    .as('crm.leads.qualify')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/leads/:id/discard', [CrmWorkspaceController, 'discardLead'])
    .as('crm.leads.discard')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))

  router
    .get('/activities', [CrmWorkspaceController, 'activities'])
    .as('crm.activities')
    .use(middleware.permission('crm.lead.view'))

  // 📊 Satış Hunisi Görünümleri (Kanban / Gantt / Liste — tek sayfa içi View Switcher) & Raporlama
  router
    .get('/', [CrmPipelineController, 'pipeline'])
    .as('crm.pipeline')
    .use(middleware.permission('crm.lead.view'))
  router
    .get('/gantt', [CrmPipelineController, 'gantt'])
    .as('crm.gantt')
    .use(middleware.permission('crm.lead.view'))
  router
    .get('/list', [CrmPipelineController, 'list'])
    .as('crm.index')
    .use(middleware.permission('crm.lead.view'))
  router
    .get('/forecast', [CrmAnalyticsController, 'forecast'])
    .as('crm.forecast')
    .use(middleware.permission('crm.lead.view'))

  // ➕ Yeni Fırsat
  router
    .get('/create', [CrmOpportunityController, 'create'])
    .as('crm.create')
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/', [CrmOpportunityController, 'store'])
    .as('crm.store')
    .use(middleware.permission('crm.lead.create'))

  // 🔍 Fırsat 360° Detayı, Aşama, Gantt Takvim, Kalemler, Aktiviteler & Dönüşüm
  router
    .get('/:id', [CrmOpportunityController, 'show'])
    .as('crm.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.view'))
  router
    .post('/:id', [CrmOpportunityController, 'update'])
    .as('crm.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/stage', [CrmPipelineController, 'updateStage'])
    .as('crm.stage')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/schedule', [CrmPipelineController, 'updateSchedule'])
    .as('crm.schedule')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/lines', [CrmOpportunityController, 'storeLine'])
    .as('crm.lines.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/lines/:lineId/delete', [CrmOpportunityController, 'destroyLine'])
    .as('crm.lines.destroy')
    .where('id', router.matchers.number())
    .where('lineId', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/auto-assign', [CrmOpportunityController, 'autoAssign'])
    .as('crm.auto_assign')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/activities', [CrmOpportunityController, 'storeActivity'])
    .as('crm.activities.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/activities/:activityId/toggle', [CrmOpportunityController, 'toggleActivity'])
    .as('crm.activities.toggle')
    .where('id', router.matchers.number())
    .where('activityId', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/activities/:activityId/delete', [CrmOpportunityController, 'destroyActivity'])
    .as('crm.activities.destroy')
    .where('id', router.matchers.number())
    .where('activityId', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/stakeholders', [CrmOpportunityController, 'storeStakeholder'])
    .as('crm.stakeholders.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/stakeholders/:stakeholderId/delete', [
      CrmOpportunityController,
      'destroyStakeholder',
    ])
    .as('crm.stakeholders.destroy')
    .where('id', router.matchers.number())
    .where('stakeholderId', router.matchers.number())
    .use(middleware.permission('crm.lead.create'))
  router
    .post('/:id/convert', [CrmOpportunityController, 'convertToSales'])
    .as('crm.convert')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.convert'))
  router
    .post('/:id/delete', [CrmOpportunityController, 'destroy'])
    .as('crm.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('crm.lead.convert'))
}
