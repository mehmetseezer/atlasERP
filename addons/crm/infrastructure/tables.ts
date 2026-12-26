import type { RegisterContext } from '@atlas/sdk'
import type { CrmTables } from '../application/tables.ts'
import type { SourceRow } from '../application/source.ts'
import type { LostReasonRow } from '../application/lost-reason.ts'
import type { StageRow } from '../application/stage.ts'
import type { CampaignRow } from '../application/campaign.ts'
import type { OpportunityRow } from '../application/opportunity.ts'
import type { OpportunityLineRow } from '../application/opportunity-line.ts'
import type { LeadRow } from '../application/lead.ts'
import type { ActivityRow } from '../application/activity.ts'
import type { ScoringRuleRow } from '../application/scoring-rule.ts'
import type { WebFormRow } from '../application/web-form.ts'
import type { SettingsRow } from '../application/settings.ts'
// atlas:row-imports

export function crmTables(data: RegisterContext['data']): CrmTables {
  return {
    sources: data.table<SourceRow>('crm_sources'),
    lostReasons: data.table<LostReasonRow>('crm_lost_reasons'),
    stages: data.table<StageRow>('crm_stages'),
    campaigns: data.table<CampaignRow>('crm_campaigns'),
    opportunities: data.table<OpportunityRow>('crm_opportunities'),
    opportunityLines: data.table<OpportunityLineRow>('crm_opportunity_lines'),
    leads: data.table<LeadRow>('crm_leads'),
    activities: data.table<ActivityRow>('crm_activities'),
    scoringRules: data.table<ScoringRuleRow>('crm_scoring_rules'),
    webForms: data.table<WebFormRow>('crm_web_forms'),
    settings: data.table<SettingsRow>('crm_settings'),
    // atlas:tables
  }
}
