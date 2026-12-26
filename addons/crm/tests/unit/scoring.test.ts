import { describe, expect, it } from 'vitest'
import { scoreLead, type ScoreFacts, type ScoreRule } from '../../domain/scoring.ts'

const rule = (criterion: string, points: number, over: Partial<ScoreRule> = {}): ScoreRule => ({ name: criterion, criterion, points, sourceId: null, industry: null, companySize: null, minActivities: null, ...over })
const facts: ScoreFacts = { sourceId: 's1', industry: 'food', companySize: 'large', email: 'a@b.test', phone: '1', consentMarketing: false, activities: 2 }

describe('aday puanlama', () => {
  it('uyan kurallar toplanır, uymayanlar dökümde görünmez', () => {
    const rules = [rule('source', 20, { sourceId: 's1' }), rule('industry', 10, { industry: 'trade' }), rule('activity', 15, { minActivities: 2 }), rule('contactInfo', 5), rule('consent', 40)]
    expect(scoreLead(rules, facts)).toEqual({ score: 40, parts: [{ name: 'source', points: 20 }, { name: 'activity', points: 15 }, { name: 'contactInfo', points: 5 }] })
  })
  it('puan sıfırın altına inmez', () => {
    expect(scoreLead([rule('companySize', -30, { companySize: 'large' })], facts).score).toBe(0)
  })
  it('değeri seçilmemiş kural boş adaya uymaz', () => {
    expect(scoreLead([rule('source', 10), rule('industry', 10), rule('activity', 10)], { ...facts, sourceId: null, industry: null }).score).toBe(0)
  })
})
