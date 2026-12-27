/** Puanlama kuralları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Ölçüt seçenekleri */
export const ScoringRuleCriterionOptions = translated([
  { value: 'source', label: 'Kaynak' },
  { value: 'industry', label: 'Sektör' },
  { value: 'companySize', label: 'Şirket büyüklüğü' },
  { value: 'activity', label: 'Yapılan aktivite sayısı' },
  { value: 'contactInfo', label: 'E-posta ve telefon dolu' },
  { value: 'consent', label: 'Pazarlama rızası var' },
] as const)
export type ScoringRuleCriterion = (typeof ScoringRuleCriterionOptions)[number]['value']

/** Sektör seçenekleri */
export const ScoringRuleIndustryOptions = translated([
  { value: 'manufacturing', label: 'Üretim' },
  { value: 'trade', label: 'Ticaret ve perakende' },
  { value: 'food', label: 'Gıda' },
  { value: 'construction', label: 'İnşaat' },
  { value: 'logistics', label: 'Lojistik' },
  { value: 'technology', label: 'Teknoloji' },
  { value: 'health', label: 'Sağlık' },
  { value: 'tourism', label: 'Turizm' },
  { value: 'public', label: 'Kamu' },
  { value: 'services', label: 'Hizmet' },
  { value: 'other', label: 'Diğer' },
] as const)
export type ScoringRuleIndustry = (typeof ScoringRuleIndustryOptions)[number]['value']

/** Şirket büyüklüğü seçenekleri */
export const ScoringRuleCompanySizeOptions = translated([
  { value: 'micro', label: '1-9 çalışan' },
  { value: 'small', label: '10-49 çalışan' },
  { value: 'medium', label: '50-249 çalışan' },
  { value: 'large', label: '250 ve üstü çalışan' },
] as const)
export type ScoringRuleCompanySize = (typeof ScoringRuleCompanySizeOptions)[number]['value']

export interface ScoringRuleDto {
  readonly id: string
  readonly name: string
  readonly criterion: ScoringRuleCriterion
  readonly sourceId: string | null
  readonly industry: ScoringRuleIndustry | null
  readonly companySize: ScoringRuleCompanySize | null
  readonly minActivities: number | null
  readonly points: number
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ScoringRuleInput {
  readonly name: string
  readonly criterion: ScoringRuleCriterion
  readonly sourceId?: string
  readonly industry?: ScoringRuleIndustry
  readonly companySize?: ScoringRuleCompanySize
  readonly minActivities?: number
  readonly points: number
  readonly active?: boolean
}

/** İzin: crm.scoring-rule.read */
export const ListScoringRules = defineQuery<Record<string, never>, ScoringRuleDto[]>('crm.list-scoring-rules.v1')
/** İzin: crm.scoring-rule.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageScoringRules = defineQuery<{ readonly grid: PageRequest }, PageResult<ScoringRuleDto>>('crm.page-scoring-rules.v1')
/** İzin: crm.scoring-rule.read */
export const GetScoringRule = defineQuery<{ readonly id: string }, ScoringRuleDto>('crm.get-scoring-rule.v1')
/** İzin: crm.scoring-rule.create */
export const CreateScoringRule = defineCommand<ScoringRuleInput, ScoringRuleDto>('crm.create-scoring-rule.v1')
/** İzin: crm.scoring-rule.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateScoringRule = defineCommand<
  ScoringRuleInput & { readonly id: string; readonly version: number },
  ScoringRuleDto
>('crm.update-scoring-rule.v1')
/** İzin: crm.scoring-rule.delete */
export const DeleteScoringRule = defineCommand<{ readonly id: string }, void>('crm.delete-scoring-rule.v1')
