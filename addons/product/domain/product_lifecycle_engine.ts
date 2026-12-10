/**
 * SAP / Dynamics 365 SCM Product Lifecycle Management (PLM) State Machine.
 */

import { type ProductLifecycleStage, isProductLifecycleStage } from './constants.ts'

export interface LifecycleTransitionCheck {
  allowed: boolean
  reason?: string
}

export interface ProductLifecycleSubject {
  name?: string | null
  internalRef?: string | null
  price?: number | null
  canBeSold?: boolean
  uomId?: number | null
  type?: string | null
}

const LEGAL_TRANSITIONS: Record<ProductLifecycleStage, ProductLifecycleStage[]> = {
  draft: ['in_review', 'approved', 'active', 'archived'],
  in_review: ['draft', 'approved', 'archived'],
  approved: ['active', 'in_review', 'archived'],
  active: ['temporarily_inactive', 'eol', 'archived'],
  temporarily_inactive: ['active', 'eol', 'archived'],
  eol: ['archived', 'active'],
  archived: ['draft'],
}

export class ProductLifecycleEngine {
  static getAllowedTransitions(current: string): ProductLifecycleStage[] {
    const stage: ProductLifecycleStage = isProductLifecycleStage(current) ? current : 'active'
    return LEGAL_TRANSITIONS[stage] || []
  }

  static canTransition(
    fromStage: string,
    toStage: string,
    subject?: ProductLifecycleSubject
  ): LifecycleTransitionCheck {
    if (!isProductLifecycleStage(toStage)) {
      return { allowed: false, reason: `Geçersiz hedef yaşam döngüsü durumu: ${toStage}` }
    }

    const normalizedFrom: ProductLifecycleStage = isProductLifecycleStage(fromStage)
      ? fromStage
      : 'active'

    if (normalizedFrom === toStage) {
      return { allowed: false, reason: 'Ürün zaten bu yaşam döngüsü aşamasında.' }
    }

    const allowedNext = LEGAL_TRANSITIONS[normalizedFrom] || []
    if (!allowedNext.includes(toStage)) {
      return {
        allowed: false,
        reason: `"${normalizedFrom}" durumundan doğrudan "${toStage}" durumuna geçiş yapılamaz.`,
      }
    }

    if (toStage === 'active' && subject) {
      if (!subject.name || subject.name.trim().length < 2) {
        return { allowed: false, reason: 'Ürünü aktifleştirmek için geçerli bir ürün adı gerekir.' }
      }
      if (subject.canBeSold && Number(subject.price || 0) <= 0) {
        return {
          allowed: false,
          reason: 'Satılabilir ürünün aktifleştirilmesi için satış fiyatı 0’dan büyük olmalıdır.',
        }
      }
    }

    return { allowed: true }
  }
}
