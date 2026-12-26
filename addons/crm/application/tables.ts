import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SourceRow } from './source.ts'
import type { LostReasonRow } from './lost-reason.ts'
import type { StageRow } from './stage.ts'
import type { CampaignRow } from './campaign.ts'
import type { OpportunityRow } from './opportunity.ts'
import type { OpportunityLineRow } from './opportunity-line.ts'
import type { LeadRow } from './lead.ts'
import type { ActivityRow } from './activity.ts'
import type { ScoringRuleRow } from './scoring-rule.ts'
import type { WebFormRow } from './web-form.ts'
import type { SettingsRow } from './settings.ts'
// atlas:row-imports

export interface CrmTables {
  sources: ScopedTable<SourceRow>
  lostReasons: ScopedTable<LostReasonRow>
  stages: ScopedTable<StageRow>
  campaigns: ScopedTable<CampaignRow>
  opportunities: ScopedTable<OpportunityRow>
  opportunityLines: ScopedTable<OpportunityLineRow>
  leads: ScopedTable<LeadRow>
  activities: ScopedTable<ActivityRow>
  scoringRules: ScopedTable<ScoringRuleRow>
  webForms: ScopedTable<WebFormRow>
  settings: ScopedTable<SettingsRow>
  // atlas:table-types
}
