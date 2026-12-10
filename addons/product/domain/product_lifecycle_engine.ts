import {
  type ProductLifecycleStage,
  PRODUCT_LIFECYCLE_TRANSITIONS,
  PRODUCT_LIFECYCLE_DEFINITIONS,
  isProductLifecycleStage,
} from '../constants.ts'

export interface LifecycleValidationInput {
  name: string | null | undefined
  internalRef: string | null | undefined
  price: number
  canBeSold: boolean
}

export interface LifecycleCheckResult {
  allowed: boolean
  reason?: string
}

/**
 * Pure Domain State Machine for Enterprise Product Lifecycle Management (PLM).
 * Enforces legal state transitions and minimum master-data readiness gates.
 */
export class ProductLifecycleEngine {
  static getAllowedTransitions(current: unknown): readonly ProductLifecycleStage[] {
    const stage: ProductLifecycleStage = isProductLifecycleStage(current) ? current : 'active'
    return PRODUCT_LIFECYCLE_TRANSITIONS[stage]
  }

  static canTransition(
    from: unknown,
    to: unknown,
    product?: LifecycleValidationInput
  ): LifecycleCheckResult {
    const fromStage: ProductLifecycleStage = isProductLifecycleStage(from) ? from : 'active'
    if (!isProductLifecycleStage(to)) {
      return { allowed: false, reason: 'Geçersiz yaşam döngüsü durumu.' }
    }

    if (fromStage === to) {
      return { allowed: false, reason: 'Ürün zaten bu yaşam döngüsü aşamasında.' }
    }

    const allowedTargets = PRODUCT_LIFECYCLE_TRANSITIONS[fromStage]
    if (!allowedTargets.includes(to)) {
      const fromLabel = PRODUCT_LIFECYCLE_DEFINITIONS[fromStage].label
      const toLabel = PRODUCT_LIFECYCLE_DEFINITIONS[to].label
      return {
        allowed: false,
        reason: `"${fromLabel}" aşamasından doğrudan "${toLabel}" aşamasına geçilemez.`,
      }
    }

    // Readiness gates before approving or activating
    if ((to === 'in_review' || to === 'approved' || to === 'active') && product) {
      if (!product.name || product.name.trim().length < 2) {
        return {
          allowed: false,
          reason: 'Ürünü aktifleştirmek için geçerli bir ürün adı zorunludur.',
        }
      }
      if (product.canBeSold && Number(product.price || 0) <= 0) {
        return {
          allowed: false,
          reason: 'Satılabilir ürünler için satış fiyatı 0’dan büyük olmalıdır.',
        }
      }
    }

    return { allowed: true }
  }
}
