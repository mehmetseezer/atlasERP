/** Puanlama kuralları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { ScoringRuleRefs } from '../../application/scoring-rule.ts'
import type { CrmTables } from '../../application/tables.ts'

export const scoringRuleRefs = (t: Pick<CrmTables, 'sources'>): ScoringRuleRefs => ({
  sourceId: (id) => t.sources.findOne({ id }),
})
