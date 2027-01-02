/** Müşteri ilişkileri · Çalışma alanı: bugün kimi aramalı, satış ne durumda (ADR-0084). */
import { __ } from '@atlas/kernel'
import { localDate, respond, sumDecimals, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetFollowUps, GetLeadScoring, LeadMachine, ListLeads, ListOpportunities, OpportunityMachine } from '../../../contracts/index.ts'
import { followUpRow, moneyText } from '../follow-up-view.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
  trendLabel?: string
}
const MAX_ROWS = 8

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const can = (p: string) => ctx.can(`crm.${p}`)
  const [lead, newLead, importing, opportunity, newOpportunity, activity, addActivity, log, overview, report, leadReport, activityReport, stage, source, lostReason, campaign, scoringRule, webForm, settings] = await Promise.all(
    ['lead.read', 'lead.create', 'lead.import', 'opportunity.read', 'opportunity.create', 'activity.read', 'activity.create', 'activity.complete', 'overview-page.read', 'opportunity.report', 'lead.report', 'activity.report', 'stage.read', 'source.read', 'lost-reason.read', 'campaign.read', 'scoring-rule.read', 'web-form.read', 'settings.manage'].map(can)
  )
  const [followUps, leads, scoring, opportunities] = await Promise.all([
    ctx.queries.ask(GetFollowUps, { scope: 'mine' }),
    lead ? ctx.queries.ask(ListLeads, {}) : [],
    lead ? ctx.queries.ask(GetLeadScoring, {}) : null,
    opportunity ? ctx.queries.ask(ListOpportunities, {}) : [],
  ])
  const list = ctx.url('follow-ups.index')
  const count = (...reasons: string[]) => followUps.filter((f) => reasons.includes(f.reason)).length
  const late = count('overdue')
  const tiles: Tile[] = [
    { title: __('Bugün yapılacak'), value: String(count('overdue', 'today')), icon: 'ti ti-phone', href: list, ...(late ? { color: 'rose', trendLabel: __('{count} gecikti', { count: late }) } : {}) },
  ]
  if (lead) {
    const open = leads.filter((l) => (LeadMachine.editable as readonly string[]).includes(l.status))
    const slow = count('lateLead')
    tiles.push({ title: __('Aranacak yeni aday'), value: String(count('lateLead', 'newLead')), icon: 'ti ti-user-plus', href: list, ...(slow ? { color: 'rose', trendLabel: __('{count} bekletildi', { count: slow }) } : {}) })
    tiles.push({ title: __('Sıcak aday'), value: String(open.filter((l) => (l.score ?? 0) >= scoring!.hotScore).length), icon: 'ti ti-flame', href: ctx.url('leads.index') })
  }
  if (opportunity) {
    const month = localDate(new Date()).slice(0, 7)
    const open = opportunities.filter((o) => (OpportunityMachine.editable as readonly string[]).includes(o.status))
    const won = opportunities.filter((o) => o.status === 'won' && o.closedOn?.startsWith(month))
    const total = (rows: typeof open) => moneyText(sumDecimals(rows.map((o) => o.expectedRevenue)))
    tiles.push({ title: __('Açık fırsatlar'), value: total(open), icon: 'ti ti-target-arrow', href: ctx.url('opportunities.board'), trendLabel: __('{count} fırsat', { count: open.length }) })
    tiles.push({ title: __('Bu ay kazanılan'), value: total(won), icon: 'ti ti-trophy', href: ctx.url('opportunities.index'), trendLabel: __('{count} fırsat', { count: won.length }) })
  }

  const link = (show: boolean | undefined, label: string, route: string) => (show ? [{ label, href: ctx.url(route) }] : [])
  /** Üretilen modül sayfalarının bağlantıları buraya eklenir */
  const links: Array<{ label: string; href: string }> = []
  const groups = [
    { title: __('Günlük iş'), links: [...link(true, __('Takip listesi'), 'follow-ups.index'), ...link(activity, __('Takvim'), 'activities.calendar'), ...link(activity, __('Aktiviteler'), 'activities.index')] },
    { title: __('Satış'), links: [...link(lead, __('Adaylar'), 'leads.index'), ...link(importing, __('Aday aktar'), 'lead-import.new'), ...link(opportunity, __('Fırsatlar'), 'opportunities.index'), ...link(opportunity, __('Huni'), 'opportunities.board'), ...link(campaign, __('Kampanyalar'), 'campaigns.index')] },
    { title: __('Raporlar'), links: [...link(overview, __('CRM panosu'), 'pages.overview'), ...link(report, __('Satış tahmini'), 'opportunities.report-forecast'), ...link(report, __('Huni raporu'), 'opportunities.report-pipeline'), ...link(report, __('Kayıp analizi'), 'opportunities.report-lost'), ...link(leadReport, __('Kaynak raporu'), 'leads.report-sources'), ...link(activityReport, __('Aktivite raporu'), 'activities.report-summary')] },
    { title: __('Kurulum'), links: [...link(stage, __('Aşamalar'), 'stages.index'), ...link(source, __('Kaynaklar'), 'sources.index'), ...link(lostReason, __('Kayıp nedenleri'), 'lost-reasons.index'), ...link(scoringRule, __('Puanlama kuralları'), 'scoring-rules.index'), ...link(webForm, __('Web formları'), 'web-forms.index'), ...link(settings, __('CRM ayarları'), 'settings.show')] },
    ...(links.length ? [{ title: __('Kayıtlar'), links }] : []),
  ].filter((g) => g.links.length)
  // atlas:tiles
  return respond.view('crm::workspace', {
    saved: ctx.query.saved === '1' ? __('Görüşme kaydedildi.') : '',
    charts: report ? ctx.url('opportunities.report-pipeline') : '',
    tiles,
    rows: followUps.slice(0, MAX_ROWS).map((f) => followUpRow(ctx, f, { log: !!log, add: !!addActivity }, 'workspace', f.ownerId ? '' : __('Sahipsiz'))),
    more: Math.max(0, followUps.length - MAX_ROWS),
    empty: !!lead && !!opportunity && !leads.length && !opportunities.length,
    actions: { followUps: list, lead: newLead ? ctx.url('leads.new') : '', opportunity: newOpportunity ? ctx.url('opportunities.new') : '', importing: importing ? ctx.url('lead-import.new') : '' },
    groups,
  })
}
