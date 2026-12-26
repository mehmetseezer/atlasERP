/** Aday puanlama (Modül Kitapçığı crm, iş kuralı 2). Saf TypeScript, I/O yok. */

export interface ScoreRule {
  readonly name: string
  readonly criterion: string
  readonly sourceId: string | null
  readonly industry: string | null
  readonly companySize: string | null
  readonly minActivities: number | null
  readonly points: number
}

export interface ScoreFacts {
  readonly sourceId: string | null
  readonly industry: string | null
  readonly companySize: string | null
  readonly email: string
  readonly phone: string
  readonly consentMarketing: boolean
  /** Yapılmış aktivite sayısı */
  readonly activities: number
}

function matches(rule: ScoreRule, f: ScoreFacts): boolean {
  switch (rule.criterion) {
    case 'source':
      return !!rule.sourceId && rule.sourceId === f.sourceId
    case 'industry':
      return !!rule.industry && rule.industry === f.industry
    case 'companySize':
      return !!rule.companySize && rule.companySize === f.companySize
    case 'activity':
      return rule.minActivities !== null && f.activities >= rule.minActivities
    case 'contactInfo':
      return !!f.email && !!f.phone
    case 'consent':
      return f.consentMarketing
    default:
      return false
  }
}

/** Uyan kuralların toplamı; eksi puanlar toplamı sıfırın altına indirmez. */
export function scoreLead(rules: readonly ScoreRule[], facts: ScoreFacts): { readonly score: number; readonly parts: ReadonlyArray<{ readonly name: string; readonly points: number }> } {
  const parts = rules.filter((r) => matches(r, facts)).map(({ name, points }) => ({ name, points }))
  return { score: Math.max(0, parts.reduce((sum, p) => sum + p.points, 0)), parts }
}
