/** Müşteri ilişkileri · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListActivities, ListCampaigns, ListLeads, ListLostReasons, ListOpportunities, ListScoringRules, ListSources, ListStages, ListWebForms } from '../../../contracts/index.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  if (await ctx.can('crm.source.read')) {
    const href = ctx.url('sources.index')
    const count = (await ctx.queries.ask(ListSources, {})).length
    tiles.push({ title: __('Kaynaklar'), value: String(count), icon: 'ti ti-world', href })
    links.push({ label: __('Kaynaklar'), href })
  }
  if (await ctx.can('crm.lost-reason.read')) {
    const href = ctx.url('lost-reasons.index')
    const count = (await ctx.queries.ask(ListLostReasons, {})).length
    tiles.push({ title: __('Kayıp nedenleri'), value: String(count), icon: 'ti ti-circle-x', href })
    links.push({ label: __('Kayıp nedenleri'), href })
  }
  if (await ctx.can('crm.stage.read')) {
    const href = ctx.url('stages.index')
    const count = (await ctx.queries.ask(ListStages, {})).length
    tiles.push({ title: __('Aşamalar'), value: String(count), icon: 'ti ti-layout-kanban', href })
    links.push({ label: __('Aşamalar'), href })
  }
  if (await ctx.can('crm.campaign.read')) {
    const href = ctx.url('campaigns.index')
    const count = (await ctx.queries.ask(ListCampaigns, {})).length
    tiles.push({ title: __('Kampanyalar'), value: String(count), icon: 'ti ti-rocket', href })
    links.push({ label: __('Kampanyalar'), href })
  }
  if (await ctx.can('crm.opportunity.read')) {
    const href = ctx.url('opportunities.index')
    const count = (await ctx.queries.ask(ListOpportunities, {})).length
    tiles.push({ title: __('Fırsatlar'), value: String(count), icon: 'ti ti-target-arrow', href })
    links.push({ label: __('Fırsatlar'), href })
  }
  if (await ctx.can('crm.lead.read')) {
    const href = ctx.url('leads.index')
    const count = (await ctx.queries.ask(ListLeads, {})).length
    tiles.push({ title: __('Adaylar'), value: String(count), icon: 'ti ti-user-plus', href })
    links.push({ label: __('Adaylar'), href })
  }
  if (await ctx.can('crm.activity.read')) {
    const href = ctx.url('activities.index')
    const count = (await ctx.queries.ask(ListActivities, {})).length
    tiles.push({ title: __('Aktiviteler'), value: String(count), icon: 'ti ti-calendar-event', href })
    links.push({ label: __('Aktiviteler'), href })
  }
  if (await ctx.can('crm.overview-page.read')) links.push({ label: __('CRM panosu'), href: ctx.url('pages.overview') })
  if (await ctx.can('crm.scoring-rule.read')) {
    const href = ctx.url('scoring-rules.index')
    const count = (await ctx.queries.ask(ListScoringRules, {})).length
    tiles.push({ title: __('Puanlama kuralları'), value: String(count), icon: 'ti ti-flame', href })
    links.push({ label: __('Puanlama kuralları'), href })
  }
  if (await ctx.can('crm.web-form.read')) {
    const href = ctx.url('web-forms.index')
    const count = (await ctx.queries.ask(ListWebForms, {})).length
    tiles.push({ title: __('Web formları'), value: String(count), icon: 'ti ti-forms', href })
    links.push({ label: __('Web formları'), href })
  }
  // atlas:tiles
  return respond.view('crm::workspace', {
    charts: (await ctx.can('crm.opportunity.report')) ? ctx.url('opportunities.report-pipeline') : '',
    tiles,
    sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [],
  })
}
