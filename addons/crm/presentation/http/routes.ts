import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as source from './controllers/source.controller.ts'
import * as lostReason from './controllers/lost-reason.controller.ts'
import * as stage from './controllers/stage.controller.ts'
import * as campaign from './controllers/campaign.controller.ts'
import * as opportunity from './controllers/opportunity.controller.ts'
import * as opportunityReports from './controllers/opportunity-reports.controller.ts'
import * as opportunityBoard from './controllers/opportunity-board.controller.ts'
import * as lead from './controllers/lead.controller.ts'
import * as leadDuplicates from './controllers/lead-duplicates.controller.ts'
import * as leadReports from './controllers/lead-reports.controller.ts'
import * as activity from './controllers/activity.controller.ts'
import * as activityReports from './controllers/activity-reports.controller.ts'
import * as activityCalendar from './controllers/activity-calendar.controller.ts'
import * as overviewPage from './pages/overview.page.ts'
import { GetSource } from '../../contracts/source.ts'
import { GetLostReason } from '../../contracts/lost-reason.ts'
import { GetStage } from '../../contracts/stage.ts'
import { GetCampaign } from '../../contracts/campaign.ts'
import { GetOpportunity, GetOpportunityTimeline } from '../../contracts/opportunity.ts'
import { GetLead, GetLeadTimeline } from '../../contracts/lead.ts'
import { GetActivity } from '../../contracts/activity.ts'
import { GetScoringRule } from '../../contracts/scoring-rule.ts'
import * as scoringRule from './controllers/scoring-rule.controller.ts'
import { GetWebForm } from '../../contracts/web-form.ts'
import * as webForm from './controllers/web-form.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as publicForm from './controllers/public-form.controller.ts'
import * as forecast from './controllers/forecast.controller.ts'
import * as followUps from './controllers/follow-ups.controller.ts'
import * as closing from './controllers/closing.controller.ts'
import * as leadConversion from './controllers/lead-conversion.controller.ts'
import * as leadImport from './controllers/lead-import.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'sources.index': {},
  'lost-reasons.index': {},
  'stages.index': {},
  'campaigns.index': { open: true },
  'opportunities.index': { mine: true, open: true },
  'leads.index': { mine: true, open: true },
  'activities.index': { mine: true, open: true },
  'scoring-rules.index': { mine: true },
  'web-forms.index': { mine: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'sources.show': { type: 'crm.source', read: GetSource, edit: 'crm.source.update' },
  'lost-reasons.show': { type: 'crm.lost-reason', read: GetLostReason, edit: 'crm.lost-reason.update' },
  'stages.show': { type: 'crm.stage', read: GetStage, edit: 'crm.stage.update' },
  'campaigns.show': { type: 'crm.campaign', read: GetCampaign, edit: 'crm.campaign.update' },
  'opportunities.show': { type: 'crm.opportunity', read: GetOpportunity, edit: 'crm.opportunity.update', timeline: GetOpportunityTimeline },
  'leads.show': { type: 'crm.lead', read: GetLead, edit: 'crm.lead.update', timeline: GetLeadTimeline },
  'activities.show': { type: 'crm.activity', read: GetActivity, edit: 'crm.activity.update' },
  'scoring-rules.show': { type: 'crm.scoring-rule', read: GetScoringRule, edit: 'crm.scoring-rule.update' },
  'web-forms.show': { type: 'crm.web-form', read: GetWebForm, edit: 'crm.web-form.update' },
  // atlas:records
}

/** Müşteri ilişkileri ekranları: /crm/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('crm.workspace.read'), workspace.index],
    ['GET', '/sources', 'sources.index', p('crm.source.read'), source.index],
    ['GET', '/sources/new', 'sources.new', p('crm.source.create'), source.create],
    ['POST', '/sources', 'sources.store', p('crm.source.create'), source.store],
    ['POST', '/sources/defaults', 'sources.defaults', p('crm.source.create'), source.loadDefaults],
    ['GET', '/sources/:id', 'sources.show', p('crm.source.read'), source.show],
    ['POST', '/sources/:id', 'sources.update', p('crm.source.update'), source.update],
    ['GET', '/sources/:id/delete', 'sources.delete', p('crm.source.delete'), source.confirmDelete],
    ['POST', '/sources/:id/delete', 'sources.destroy', p('crm.source.delete'), source.destroy],
    ['GET', '/lost-reasons', 'lost-reasons.index', p('crm.lost-reason.read'), lostReason.index],
    ['GET', '/lost-reasons/new', 'lost-reasons.new', p('crm.lost-reason.create'), lostReason.create],
    ['POST', '/lost-reasons', 'lost-reasons.store', p('crm.lost-reason.create'), lostReason.store],
    ['POST', '/lost-reasons/defaults', 'lost-reasons.defaults', p('crm.lost-reason.create'), lostReason.loadDefaults],
    ['GET', '/lost-reasons/:id', 'lost-reasons.show', p('crm.lost-reason.read'), lostReason.show],
    ['POST', '/lost-reasons/:id', 'lost-reasons.update', p('crm.lost-reason.update'), lostReason.update],
    ['GET', '/lost-reasons/:id/delete', 'lost-reasons.delete', p('crm.lost-reason.delete'), lostReason.confirmDelete],
    ['POST', '/lost-reasons/:id/delete', 'lost-reasons.destroy', p('crm.lost-reason.delete'), lostReason.destroy],
    ['GET', '/stages', 'stages.index', p('crm.stage.read'), stage.index],
    ['GET', '/stages/new', 'stages.new', p('crm.stage.create'), stage.create],
    ['POST', '/stages', 'stages.store', p('crm.stage.create'), stage.store],
    ['POST', '/stages/defaults', 'stages.defaults', p('crm.stage.create'), stage.loadDefaults],
    ['GET', '/stages/:id', 'stages.show', p('crm.stage.read'), stage.show],
    ['POST', '/stages/:id', 'stages.update', p('crm.stage.update'), stage.update],
    ['GET', '/stages/:id/delete', 'stages.delete', p('crm.stage.delete'), stage.confirmDelete],
    ['POST', '/stages/:id/delete', 'stages.destroy', p('crm.stage.delete'), stage.destroy],
    ['GET', '/campaigns', 'campaigns.index', p('crm.campaign.read'), campaign.index],
    ['GET', '/campaigns/new', 'campaigns.new', p('crm.campaign.create'), campaign.create],
    ['POST', '/campaigns', 'campaigns.store', p('crm.campaign.create'), campaign.store],
    ['GET', '/campaigns/:id', 'campaigns.show', p('crm.campaign.read'), campaign.show],
    ['POST', '/campaigns/:id', 'campaigns.update', p('crm.campaign.update'), campaign.update],
    ['GET', '/campaigns/:id/delete', 'campaigns.delete', p('crm.campaign.delete'), campaign.confirmDelete],
    ['POST', '/campaigns/:id/delete', 'campaigns.destroy', p('crm.campaign.delete'), campaign.destroy],
    ['POST', '/campaigns/:id/start', 'campaigns.start', p('crm.campaign.start'), campaign.act('start')],
    ['POST', '/campaigns/:id/finish', 'campaigns.finish', p('crm.campaign.finish'), campaign.act('finish')],
    ['GET', '/opportunities', 'opportunities.index', p('crm.opportunity.read'), opportunity.index],
    ['GET', '/opportunities/new', 'opportunities.new', p('crm.opportunity.create'), opportunity.create],
    ['GET', '/opportunities/export', 'opportunities.export', p('crm.opportunity.export'), opportunityReports.exportAll],
    ['GET', '/opportunities/reports/pipeline', 'opportunities.report-pipeline', p('crm.opportunity.report'), opportunityReports.report('pipeline')],
    ['GET', '/opportunities/reports/pipeline/export', 'opportunities.report-pipeline-export', p('crm.opportunity.export'), opportunityReports.exportReport('pipeline')],
    ['GET', '/opportunities/reports/lost', 'opportunities.report-lost', p('crm.opportunity.report'), opportunityReports.report('lost')],
    ['GET', '/opportunities/reports/lost/export', 'opportunities.report-lost-export', p('crm.opportunity.export'), opportunityReports.exportReport('lost')],
    ['GET', '/opportunities/reports/forecast', 'opportunities.report-forecast', p('crm.opportunity.report'), forecast.show],
    ['GET', '/opportunities/reports/forecast/export', 'opportunities.report-forecast-export', p('crm.opportunity.export'), forecast.exportCsv],
    ['GET', '/opportunities/board', 'opportunities.board', p('crm.opportunity.read'), opportunityBoard.board],
    ['POST', '/opportunities', 'opportunities.store', p('crm.opportunity.create'), opportunity.store],
    ['GET', '/opportunities/:id', 'opportunities.show', p('crm.opportunity.read'), opportunity.show],
    ['POST', '/opportunities/:id', 'opportunities.update', p('crm.opportunity.update'), opportunity.update],
    ['GET', '/opportunities/:id/delete', 'opportunities.delete', p('crm.opportunity.delete'), opportunity.confirmDelete],
    ['POST', '/opportunities/:id/delete', 'opportunities.destroy', p('crm.opportunity.delete'), opportunity.destroy],
    ['POST', '/opportunities/:id/quote', 'opportunities.quote', p('crm.opportunity.quote'), opportunity.act('quote')],
    ['POST', '/opportunities/:id/win', 'opportunities.win', p('crm.opportunity.win'), opportunity.act('win')],
    ['POST', '/opportunities/:id/lose', 'opportunities.lose', p('crm.opportunity.lose'), opportunity.act('lose')],
    ['POST', '/opportunities/:id/reopen', 'opportunities.reopen', p('crm.opportunity.reopen'), opportunity.act('reopen')],
    ['POST', '/opportunities/:id/move', 'opportunities.move', p('crm.opportunity.update'), opportunityBoard.move],
    ['GET', '/leads', 'leads.index', p('crm.lead.read'), lead.index],
    ['GET', '/leads/new', 'leads.new', p('crm.lead.create'), lead.create],
    ['GET', '/leads/export', 'leads.export', p('crm.lead.export'), leadReports.exportAll],
    ['GET', '/leads/reports/sources', 'leads.report-sources', p('crm.lead.report'), leadReports.report('sources')],
    ['GET', '/leads/reports/sources/export', 'leads.report-sources-export', p('crm.lead.export'), leadReports.exportReport('sources')],
    ['POST', '/leads', 'leads.store', p('crm.lead.create'), lead.store],
    ['GET', '/leads/:id', 'leads.show', p('crm.lead.read'), lead.show],
    ['POST', '/leads/:id', 'leads.update', p('crm.lead.update'), lead.update],
    ['GET', '/leads/:id/delete', 'leads.delete', p('crm.lead.delete'), lead.confirmDelete],
    ['POST', '/leads/:id/delete', 'leads.destroy', p('crm.lead.delete'), lead.destroy],
    ['POST', '/leads/:id/link-partner', 'leads.link-partner', p('crm.lead.update'), leadDuplicates.linkPartner],
    ['POST', '/leads/:id/contact', 'leads.contact', p('crm.lead.contact'), lead.act('contact')],
    ['POST', '/leads/:id/qualify', 'leads.qualify', p('crm.lead.qualify'), lead.act('qualify')],
    ['POST', '/leads/:id/convert', 'leads.convert', p('crm.lead.convert'), lead.act('convert')],
    ['POST', '/leads/:id/disqualify', 'leads.disqualify', p('crm.lead.disqualify'), lead.act('disqualify')],
    ['GET', '/activities', 'activities.index', p('crm.activity.read'), activity.index],
    ['GET', '/activities/new', 'activities.new', p('crm.activity.create'), activity.create],
    ['GET', '/activities/export', 'activities.export', p('crm.activity.export'), activityReports.exportAll],
    ['GET', '/activities/reports/summary', 'activities.report-summary', p('crm.activity.report'), activityReports.report('summary')],
    ['GET', '/activities/reports/summary/export', 'activities.report-summary-export', p('crm.activity.export'), activityReports.exportReport('summary')],
    ['GET', '/activities/calendar', 'activities.calendar', p('crm.activity.read'), activityCalendar.calendar],
    ['POST', '/activities', 'activities.store', p('crm.activity.create'), activity.store],
    ['GET', '/activities/:id', 'activities.show', p('crm.activity.read'), activity.show],
    ['POST', '/activities/:id', 'activities.update', p('crm.activity.update'), activity.update],
    ['GET', '/activities/:id/delete', 'activities.delete', p('crm.activity.delete'), activity.confirmDelete],
    ['POST', '/activities/:id/delete', 'activities.destroy', p('crm.activity.delete'), activity.destroy],
    ['POST', '/activities/:id/complete', 'activities.complete', p('crm.activity.complete'), activity.act('complete')],
    ['GET', '/pages/overview', 'pages.overview', p('crm.overview-page.read'), overviewPage.show],
    ['GET', '/scoring-rules', 'scoring-rules.index', p('crm.scoring-rule.read'), scoringRule.index],
    ['GET', '/scoring-rules/new', 'scoring-rules.new', p('crm.scoring-rule.create'), scoringRule.create],
    ['POST', '/scoring-rules', 'scoring-rules.store', p('crm.scoring-rule.create'), scoringRule.store],
    ['GET', '/scoring-rules/:id', 'scoring-rules.show', p('crm.scoring-rule.read'), scoringRule.show],
    ['POST', '/scoring-rules/:id', 'scoring-rules.update', p('crm.scoring-rule.update'), scoringRule.update],
    ['GET', '/scoring-rules/:id/delete', 'scoring-rules.delete', p('crm.scoring-rule.delete'), scoringRule.confirmDelete],
    ['POST', '/scoring-rules/:id/delete', 'scoring-rules.destroy', p('crm.scoring-rule.delete'), scoringRule.destroy],
    ['GET', '/web-forms', 'web-forms.index', p('crm.web-form.read'), webForm.index],
    ['GET', '/web-forms/new', 'web-forms.new', p('crm.web-form.create'), webForm.create],
    ['POST', '/web-forms', 'web-forms.store', p('crm.web-form.create'), webForm.store],
    ['GET', '/web-forms/:id', 'web-forms.show', p('crm.web-form.read'), webForm.show],
    ['POST', '/web-forms/:id', 'web-forms.update', p('crm.web-form.update'), webForm.update],
    ['GET', '/web-forms/:id/delete', 'web-forms.delete', p('crm.web-form.delete'), webForm.confirmDelete],
    ['POST', '/web-forms/:id/delete', 'web-forms.destroy', p('crm.web-form.delete'), webForm.destroy],
    ['GET', '/settings', 'settings.show', p('crm.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('crm.settings.manage'), settings.update],
    ['POST', '/web-forms/:id/renew', 'web-forms.renew', p('crm.web-form.update'), webForm.renew],
    ['GET', '/forms/:token', 'public-form.show', { publicLink: 'crm.web-form' }, publicForm.show],
    ['POST', '/forms/:token', 'public-form.submit', { publicLink: 'crm.web-form' }, publicForm.submit],
    ['GET', '/follow-ups', 'follow-ups.index', p('crm.workspace.read'), followUps.index],
    ['GET', '/follow-ups/log', 'contact-log.new', p('crm.activity.complete'), followUps.newLog],
    ['POST', '/follow-ups/log', 'contact-log.store', p('crm.activity.complete'), followUps.storeLog],
    ['GET', '/leads/:id/to-opportunity', 'leads.to-opportunity', p('crm.lead.convert'), leadConversion.show],
    ['POST', '/leads/:id/to-opportunity', 'leads.to-opportunity-store', p('crm.lead.convert'), leadConversion.store],
    ['GET', '/leads/:id/close', 'leads.close', p('crm.lead.disqualify'), closing.rejectLead],
    ['POST', '/leads/:id/close', 'leads.close-store', p('crm.lead.disqualify'), closing.storeRejected],
    ['GET', '/opportunities/:id/close', 'opportunities.close', p('crm.opportunity.lose'), closing.loseOpportunity],
    ['POST', '/opportunities/:id/close', 'opportunities.close-store', p('crm.opportunity.lose'), closing.storeLost],
    ['GET', '/lead-import', 'lead-import.new', p('crm.lead.import'), leadImport.show],
    ['POST', '/lead-import', 'lead-import.store', p('crm.lead.import'), leadImport.store],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name], ...(name === 'lead-import.store' ? { uploads: true } : {}) })
}
