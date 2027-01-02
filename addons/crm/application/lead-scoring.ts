/**
 * Kurallı aday puanı (Modül Kitapçığı crm, iş kuralı 2). Etkin kural varken puan aday, aktivite ya da kural değişince yeniden
 * hesaplanır; kural yoksa elle girilen puan kalır. Eşiğe ulaşan adayın sahibine bildirim gider.
 */
import { NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetLeadScore, GetLeadScoring, LeadMachine, type LeadScoreDto, type LeadScoringDto } from '../contracts/index.ts'
import { scoreLead, type ScoreRule } from '../domain/scoring.ts'
import { visibleLead } from './lead.ts'
import type { LeadScorer, ScoredLead } from './lead-scorer.ts'
import { loadSettings } from './settings.ts'
import type { CrmTables } from './tables.ts'
import type { TeamDirectory } from './team-directory.ts'

const RESOURCE = 'crm.lead'
const OPEN: readonly string[] = LeadMachine.editable

export type ScoringTables = Pick<CrmTables, 'leads' | 'activities' | 'scoringRules' | 'settings'>

const activeRules = async (t: ScoringTables): Promise<ScoreRule[]> =>
  (await t.scoringRules.find({ active: 1 }, { orderBy: [['name', 'asc']] })).map((r) => ({
    name: r.name,
    criterion: r.criterion,
    sourceId: r.source_id,
    industry: r.industry,
    companySize: r.company_size,
    minActivities: r.min_activities,
    points: r.points,
  }))

const evaluate = async (t: ScoringTables, rules: readonly ScoreRule[], lead: ScoredLead) =>
  scoreLead(rules, {
    sourceId: lead.source_id,
    industry: lead.industry,
    companySize: lead.company_size,
    email: lead.email,
    phone: lead.phone,
    consentMarketing: lead.consent_marketing === 1,
    // Ulaşılamayan arama etkileşim değildir.
    activities: (await t.activities.find({ lead_id: lead.id, status: 'done' })).filter((a) => a.result !== 'no_answer').length,
  })

export const isHot = (lead: { readonly status: string; readonly score: number | null }, hotScore: number) =>
  OPEN.includes(lead.status) && (lead.score ?? 0) >= hotScore

export function leadScorer(t: ScoringTables): LeadScorer {
  async function apply<T extends ScoredLead>(ctx: HandlerContext, rules: readonly ScoreRule[], hotScore: number, lead: T): Promise<T> {
    if (!rules.length || !OPEN.includes(lead.status)) return lead
    const { score } = await evaluate(t, rules, lead)
    if (score === lead.score) return lead
    await t.leads.update({ id: lead.id }, { score })
    const after = { ...lead, score }
    if (lead.owner_id && isHot(after, hotScore) && !isHot(lead, hotScore))
      await ctx.notifications.notify([lead.owner_id], {
        kind: 'crm.lead-hot',
        title: sourceText('Aday sıcak oldu'),
        body: [lead.number, lead.title, `${score} puan`].join(' · '),
        link: `/crm/leads/${lead.id}`,
        resource: { type: RESOURCE, id: lead.id },
      })
    return after
  }
  const load = async () => [await activeRules(t), (await loadSettings(t.settings)).hotLeadScore] as const
  return {
    async refresh(ctx, lead) {
      return apply(ctx, ...(await load()), lead)
    },
    async refreshById(ctx, ids) {
      const [rules, hotScore] = await load()
      for (const id of new Set(ids)) {
        const lead = id && rules.length ? await t.leads.lockForUpdate({ id }) : undefined
        if (lead) await apply(ctx, rules, hotScore, lead)
      }
    },
    async refreshAll(ctx) {
      const [rules, hotScore] = await load()
      if (!rules.length) return
      for (const lead of await t.leads.select({ where: { status: { in: [...OPEN] } } })) await apply(ctx, rules, hotScore, lead)
    },
  }
}

export function leadScoringQueryHandlers(t: ScoringTables, teams: TeamDirectory) {
  const access = { permission: 'crm.lead.read' } as const
  const status: QueryHandlerRegistration<Record<string, never>, LeadScoringDto> = {
    query: GetLeadScoring,
    access,
    handle: async () => ({ automatic: (await t.scoringRules.count({ active: 1 })) > 0, hotScore: (await loadSettings(t.settings)).hotLeadScore }),
  }
  const score: QueryHandlerRegistration<{ id: string }, LeadScoreDto> = {
    query: GetLeadScore,
    access,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const lead = await t.leads.findOne({ id })
      if (!lead || !(await visibleLead(ctx, teams))(lead)) throw new NotFoundError(__('Aday bulunamadı.'))
      const [rules, { hotLeadScore: hotScore }] = [await activeRules(t), await loadSettings(t.settings)]
      return { automatic: rules.length > 0, hotScore, hot: isHot(lead, hotScore), parts: rules.length ? (await evaluate(t, rules, lead)).parts : [] }
    },
  }
  return [status, score]
}
