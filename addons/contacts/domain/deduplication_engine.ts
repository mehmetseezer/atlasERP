/**
 * DeduplicationEngine — Dynamics 365 / Oracle TCA Duplicate Detection Engine.
 */

export interface PartnerFingerprint {
  id: number
  bpCode: string | null
  name: string
  taxId: string | null
  email: string | null
  phone: string | null
  city: string | null
  lifecycleStatus: string
}

export interface DuplicateCandidatePair {
  primary: PartnerFingerprint
  duplicate: PartnerFingerprint
  matchReasons: string[]
  confidence: number
}

function normalizeText(value: string | null | undefined): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s.,\-_/()]+/g, ' ')
    .replace(/\b(a\s*s|ltd|sti|tic|san|ve|as|inc|llc|gmbh)\b/g, '')
    .trim()
}

function normalizePhone(value: string | null | undefined): string {
  const digits = String(value || '').replace(/\D+/g, '')
  return digits.length >= 10 ? digits.slice(-10) : digits
}

export class DeduplicationEngine {
  static findDuplicates(records: PartnerFingerprint[]): DuplicateCandidatePair[] {
    const active = records.filter((r) => r.lifecycleStatus !== 'archived')
    const pairs: DuplicateCandidatePair[] = []

    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i]
        const b = active[j]
        const reasons: string[] = []
        let confidence = 0

        const taxA = String(a.taxId || '').replace(/\D+/g, '')
        const taxB = String(b.taxId || '').replace(/\D+/g, '')
        if (taxA.length >= 8 && taxA === taxB) {
          reasons.push(`Aynı VKN/TCKN (${taxA})`)
          confidence += 65
        }

        const emailA = String(a.email || '')
          .trim()
          .toLowerCase()
        const emailB = String(b.email || '')
          .trim()
          .toLowerCase()
        if (emailA && emailA === emailB) {
          reasons.push(`Aynı E-posta (${emailA})`)
          confidence += 45
        }

        const phoneA = normalizePhone(a.phone)
        const phoneB = normalizePhone(b.phone)
        if (phoneA.length >= 10 && phoneA === phoneB) {
          reasons.push(`Aynı Telefon`)
          confidence += 35
        }

        const nameA = normalizeText(a.name)
        const nameB = normalizeText(b.name)
        if (
          nameA.length >= 4 &&
          nameB.length >= 4 &&
          (nameA === nameB || nameA.includes(nameB) || nameB.includes(nameA))
        ) {
          reasons.push('Benzer Cari Unvan')
          confidence += 30
        }

        if (reasons.length > 0 && confidence >= 30) {
          pairs.push({
            primary: a.id < b.id ? a : b,
            duplicate: a.id < b.id ? b : a,
            matchReasons: reasons,
            confidence: Math.min(100, confidence),
          })
        }
      }
    }

    return pairs.sort((x, y) => y.confidence - x.confidence)
  }
}
