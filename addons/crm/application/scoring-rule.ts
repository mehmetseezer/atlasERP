/**
 * Puanlama kuralları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateScoringRule,
  DeleteScoringRule,
  GetScoringRule,
  ListScoringRules,
  PageScoringRules,
  UpdateScoringRule,
  type ScoringRuleCriterion,
  type ScoringRuleIndustry,
  type ScoringRuleCompanySize,
  type ScoringRuleDto,
  type ScoringRuleInput,
} from '../contracts/index.ts'
import type { LeadScorer } from './lead-scorer.ts'

export type ScoringRuleRow = {
  id: string
  company_id: string
  name: string
  criterion: string
  source_id: string | null
  industry: string | null
  company_size: string | null
  min_activities: number | null
  points: number
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'crm.scoring-rule.read' } as const
const CREATE = { permission: 'crm.scoring-rule.create' } as const
const UPDATE = { permission: 'crm.scoring-rule.update' } as const
const DELETE = { permission: 'crm.scoring-rule.delete' } as const
const RESOURCE = 'crm.scoring-rule'


export function toScoringRule(r: ScoringRuleRow): ScoringRuleDto {
  return {
    id: r.id,
    name: r.name,
    criterion: r.criterion as ScoringRuleCriterion,
    sourceId: r.source_id,
    industry: r.industry as ScoringRuleIndustry | null,
    companySize: r.company_size as ScoringRuleCompanySize | null,
    minActivities: r.min_activities,
    points: r.points,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readScoringRuleInput(r: InputReader): ScoringRuleInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const criterion = r.text('criterion', { required: true, pattern: /^(source|industry|companySize|activity|contactInfo|consent)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const sourceId = r.text('sourceId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const industry = r.text('industry', { pattern: /^(manufacturing|trade|food|construction|logistics|technology|health|tourism|public|services|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const companySize = r.text('companySize', { pattern: /^(micro|small|medium|large)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const minActivities = r.int('minActivities', { min: 1 })
  const points = r.int('points', { required: true, min: 0 })
  const active = r.bool('active') ?? true
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    sourceId: ['source'].includes(criterion ?? ''),
    industry: ['industry'].includes(criterion ?? ''),
    companySize: ['companySize'].includes(criterion ?? ''),
    minActivities: ['activity'].includes(criterion ?? ''),
  }
  if (shown.sourceId && !sourceId) r.issues.push({ path: 'sourceId', message: __('zorunlu') })
  if (shown.industry && !industry) r.issues.push({ path: 'industry', message: __('zorunlu') })
  if (shown.companySize && !companySize) r.issues.push({ path: 'companySize', message: __('zorunlu') })
  if (shown.minActivities && minActivities === undefined) r.issues.push({ path: 'minActivities', message: __('zorunlu') })
  return {
    name,
    criterion: criterion as ScoringRuleCriterion,
    ...(shown.sourceId && sourceId !== undefined ? { sourceId } : {}),
    ...(shown.industry && industry !== undefined ? { industry: industry as ScoringRuleIndustry } : {}),
    ...(shown.companySize && companySize !== undefined ? { companySize: companySize as ScoringRuleCompanySize } : {}),
    ...(shown.minActivities && minActivities !== undefined ? { minActivities } : {}),
    points: points as number,
    active,
  }
}

const columnsOf = (input: ScoringRuleInput) => ({
    name: input.name,
    criterion: input.criterion,
    source_id: input.sourceId ?? null,
    industry: input.industry ?? null,
    company_size: input.companySize ?? null,
    min_activities: input.minActivities ?? null,
    points: input.points,
    active: input.active ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/scoring-rule-refs.ts). */
export interface ScoringRuleRefs {
  sourceId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ScoringRuleRefs, input: ScoringRuleInput, before?: ScoringRuleRow) {
  const links = [
    { path: 'sourceId', value: input.sourceId, old: before?.source_id, find: refs.sourceId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

export function scoringRuleQueryHandlers(table: ScopedTable<ScoringRuleRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ScoringRuleDto[]> = {
    query: ListScoringRules,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toScoringRule)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ScoringRuleDto>> = {
    query: PageScoringRules,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { name: 'name', sourceId: 'source_id' }
      )
      return { ...found, rows: found.rows.map(toScoringRule) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ScoringRuleDto> = {
    query: GetScoringRule,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Puanlama kuralı bulunamadı.'))
      return toScoringRule(row)
    },
  }
  return [list, page, get]
}

export function scoringRuleCommandHandlers(table: ScopedTable<ScoringRuleRow>, refs: ScoringRuleRefs, scorer: LeadScorer) {
  const create: CommandHandlerRegistration<ScoringRuleInput, ScoringRuleDto> = {
    command: CreateScoringRule,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readScoringRuleInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: ScoringRuleRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      await scorer.refreshAll(ctx)
      return toScoringRule(row)
    },
  }

  const update: CommandHandlerRegistration<ScoringRuleInput & { id: string; version: number }, ScoringRuleDto> = {
    command: UpdateScoringRule,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readScoringRuleInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Puanlama kuralı bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      await scorer.refreshAll(ctx)
      return toScoringRule({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteScoringRule,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Puanlama kuralı bulunamadı.'))
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
      await scorer.refreshAll(ctx)
    },
  }

  return [create, update, remove]
}
