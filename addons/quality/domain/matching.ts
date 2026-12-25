/** Kontrol planı eşleştirme (iş kuralı 1). Saf TypeScript, I/O yok. */

export interface MatchablePlan {
  readonly productId: string | null
  readonly categoryId: string | null
  readonly supplierId: string | null
  /** Boşsa her iş merkezi */
  readonly workcenterId: string
}

export interface MatchTarget {
  readonly productId: string
  /** Ürünün kategorisi ve üstleri, en yakın önce */
  readonly categoryIds: readonly string[]
  readonly supplierId?: string | null | undefined
  readonly workcenterId?: string | undefined
}

/** Küçük olan önce gelir: ürün + tedarikçi, ürün, kategori + tedarikçi, kategori. Uymayan planda null. */
function rank(plan: MatchablePlan, target: MatchTarget): readonly number[] | null {
  if (plan.supplierId && plan.supplierId !== target.supplierId) return null
  if (plan.workcenterId && plan.workcenterId !== target.workcenterId) return null
  const depth = plan.productId ? 0 : target.categoryIds.indexOf(plan.categoryId ?? '')
  if (plan.productId ? plan.productId !== target.productId : depth < 0) return null
  return [(plan.productId ? 0 : 2) + (plan.supplierId ? 0 : 1), depth, plan.workcenterId ? 0 : 1]
}

const compare = (a: readonly number[], b: readonly number[]) => {
  for (const [i, x] of a.entries()) if (x !== b[i]) return x - b[i]!
  return 0
}

export function matchPlan<P extends MatchablePlan>(plans: readonly P[], target: MatchTarget): P | undefined {
  return plans
    .flatMap((plan) => {
      const order = rank(plan, target)
      return order ? [{ plan, order }] : []
    })
    .sort((a, b) => compare(a.order, b.order))[0]?.plan
}
