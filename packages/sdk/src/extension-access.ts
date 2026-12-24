/** Genişleme noktası tanımları ve sahip modülün çalıştırma yüzeyi (PDF 11.2). */
export interface DecisionPoint<I> {
  readonly kind: 'decision'
  readonly name: string
  /** @internal yalnızca tip taşıyıcı */
  readonly __types?: { input: I }
}

export interface ProviderPoint<I, O> {
  readonly kind: 'provider'
  readonly name: string
  /** @internal yalnızca tip taşıyıcı */
  readonly __types?: { input: I; output: O }
}

export interface PanelSlot<I> {
  readonly kind: 'panel'
  readonly name: string
  /** @internal yalnızca tip taşıyıcı */
  readonly __types?: { input: I }
}

export type ExtensionPoint = DecisionPoint<unknown> | ProviderPoint<unknown, unknown> | PanelSlot<unknown>

export function defineDecisionPoint<I>(name: string): DecisionPoint<I> {
  return Object.freeze({ kind: 'decision' as const, name })
}

export function defineProviderPoint<I, O>(name: string): ProviderPoint<I, O> {
  return Object.freeze({ kind: 'provider' as const, name })
}

export function definePanelSlot<I>(name: string): PanelSlot<I> {
  return Object.freeze({ kind: 'panel' as const, name })
}

export type Decision = { readonly allow: true } | { readonly allow: false; readonly reason: string }

export const allow: Decision = Object.freeze({ allow: true as const })
export function deny(reason: string): Decision {
  return Object.freeze({ allow: false as const, reason })
}

/** Sahip modülün kendi noktalarını çalıştırması (command handler'ında). */
export interface ExtensionAccess {
  /** Bütün karar katkılarını sorar; ilk "hayır" döner. Katkı yoksa izin verilir. */
  check<I>(point: DecisionPoint<I>, input: I): Promise<Decision>
  /** check ile aynı; "hayır" ise gerekçeyle DomainError fırlatır. */
  require<I>(point: DecisionPoint<I>, input: I): Promise<void>
  /** Sağlayıcı katkılarından ilk değeri döner; yoksa undefined. */
  provide<I, O>(point: ProviderPoint<I, O>, input: I): Promise<O | undefined>
  /** Bütün sağlayıcı katkılarının değerlerini öncelik sırasıyla döner (ör. seçilebilir entegratörler). */
  collect<I, O>(point: ProviderPoint<I, O>, input: I): Promise<O[]>
}
