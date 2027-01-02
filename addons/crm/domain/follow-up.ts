/** Takip listesi kuralları (ADR-0084). Saf TypeScript, I/O yok; metinler ekran katmanındadır. */

/** Listeye düşme nedenleri, önem sırasıyla */
export const FOLLOW_UP_REASONS = ['overdue', 'today', 'lateLead', 'newLead', 'closePassed', 'quoteDue', 'silent', 'noNextStep'] as const
export type FollowUpReason = (typeof FOLLOW_UP_REASONS)[number]

export interface FollowUpRules {
  /** Bu kadar gün görüşülmeyen kayıt sessizdir */
  readonly silentDays: number
  /** Yeni aday bu süre içinde aranmalıdır */
  readonly leadResponseDays: number
  readonly nextStepRule: boolean
}

export interface FollowUpFacts {
  /** Henüz görüşülmemiş aday */
  readonly fresh: boolean
  readonly createdOn: string
  /** Ulaşılan son görüşmenin günü */
  readonly lastTouch: string | null
  /** Planlanmış en erken aktivitenin günü */
  readonly nextOn: string | null
  readonly expectedClose: string | null
  /** Satıştaki açık teklifin takip günü */
  readonly quoteFollowUp: string | null
}

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/**
 * Açık kayıt bugün neden ilgi istiyor; istemiyorsa undefined. Günü gelen iş her şeyin önündedir. Geçmiş kapanış tarihi ileride
 * planlanmış iş olsa da görünür: tahmin yanlış hesaplanır. Planlı işi ya da teklif takibi olan kayıt sessiz sayılmaz.
 */
export function followUpReason(f: FollowUpFacts, today: string, rules: FollowUpRules): { readonly reason: FollowUpReason; readonly days: number } | undefined {
  if (f.nextOn && f.nextOn <= today) return { reason: f.nextOn < today ? 'overdue' : 'today', days: daysBetween(f.nextOn, today) }
  if (f.expectedClose && f.expectedClose < today) return { reason: 'closePassed', days: daysBetween(f.expectedClose, today) }
  if (f.nextOn) return undefined
  if (f.fresh) {
    const days = daysBetween(f.createdOn, today)
    return { reason: days > rules.leadResponseDays ? 'lateLead' : 'newLead', days }
  }
  if (f.quoteFollowUp) return f.quoteFollowUp <= today ? { reason: 'quoteDue', days: daysBetween(f.quoteFollowUp, today) } : undefined
  const quiet = daysBetween(f.lastTouch ?? f.createdOn, today)
  if (quiet >= rules.silentDays) return { reason: 'silent', days: quiet }
  return rules.nextStepRule ? { reason: 'noNextStep', days: quiet } : undefined
}
