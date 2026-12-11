/**
 * BusinessPartnerQualityEngine — Oracle Fusion EDQ-inspired 0-100 Data Quality Scoring.
 */

export interface QualityEvaluationInput {
  name?: string | null
  legalName?: string | null
  taxId?: string | null
  taxOffice?: string | null
  email?: string | null
  phone?: string | null
  city?: string | null
  address?: string | null
  paymentTermId?: number | null
  segmentId?: number | null
  addressesCount?: number
  bankAccountsCount?: number
  verifiedDocumentsCount?: number
  relationshipsCount?: number
  type?: string
}

export interface QualityResult {
  score: number
  grade: 'A' | 'B' | 'C' | 'D'
  missingItems: string[]
}

export class BusinessPartnerQualityEngine {
  static evaluate(input: QualityEvaluationInput): QualityResult {
    let score = 0
    const missingItems: string[] = []
    const isCompany = input.type !== 'individual'

    // 1. Core Identity (15 pts)
    if (input.name && input.name.trim().length >= 2) {
      score += 10
    } else {
      missingItems.push('İş ortağı adı')
    }
    if (!isCompany || (input.legalName && input.legalName.trim().length >= 2)) {
      score += 5
    } else {
      missingItems.push('Resmi ticari unvan')
    }

    // 2. Tax & Fiscal Identity (20 pts)
    if (input.taxId && input.taxId.trim().length >= 8) {
      score += 14
    } else {
      missingItems.push('VKN / TCKN')
    }
    if (!isCompany || (input.taxOffice && input.taxOffice.trim().length >= 2)) {
      score += 6
    } else {
      missingItems.push('Vergi dairesi')
    }

    // 3. Contact Channels (15 pts)
    if (input.email && input.email.includes('@')) {
      score += 8
    } else {
      missingItems.push('E-posta adresi')
    }
    if (input.phone && input.phone.trim().length >= 7) {
      score += 7
    } else {
      missingItems.push('Telefon numarası')
    }

    // 4. Address Book (15 pts)
    if ((input.addressesCount || 0) > 0 || (input.city && input.address)) {
      score += 15
    } else {
      missingItems.push('Kayıtlı adres')
    }

    // 5. Commercial Setup (15 pts)
    if (input.paymentTermId) {
      score += 8
    } else {
      missingItems.push('Ödeme vadesi')
    }
    if (input.segmentId) {
      score += 7
    } else {
      missingItems.push('Cari segmenti / grubu')
    }

    // 6. Banking & KYC (20 pts)
    if ((input.bankAccountsCount || 0) > 0) {
      score += 10
    } else {
      missingItems.push('Banka / IBAN hesabı')
    }
    if ((input.verifiedDocumentsCount || 0) > 0) {
      score += 10
    } else {
      missingItems.push('Doğrulanmış KYC belgesi')
    }

    const bounded = Math.max(0, Math.min(100, Math.round(score)))
    let grade: 'A' | 'B' | 'C' | 'D' = 'D'
    if (bounded >= 85) grade = 'A'
    else if (bounded >= 65) grade = 'B'
    else if (bounded >= 40) grade = 'C'

    return { score: bounded, grade, missingItems }
  }
}
