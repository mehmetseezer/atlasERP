import type { QueryBus } from './messages.ts'
import type { Decision, DecisionPoint, ExtensionPoint, PanelSlot, ProviderPoint } from './extension-access.ts'

export * from './extension-access.ts'

/**
 * Genişleme noktaları (PDF 11.2; Modül Kitapçığı kural 7). Sahip modül noktayı contracts'ta
 * tanımlar ve register'da bildirir; başka modüller sahibin kodunu değiştirmeden katkı yapar.
 *
 * - Karar noktası (`<modül>.can-…`): katkıların hepsi izin vermelidir; biri "hayır" ve gerekçe dönerse işlem durur.
 * - Sağlayıcı noktası (ör. `finance.invoice-numbering`): önceliği en yüksek ve değer dönen ilk katkı geçerlidir;
 *   sahip modül isterse katkıların hepsini `collect` ile okur (ör. `edocument.integrators`).
 * - Panel yuvası (`<modül>.…-panel`): kayıt ekranında başka modüllerin paneli; izni olmayan kullanıcı görmez.
 */
/** Katkı işleyicilerine verilen bağlam: çağıran işlemin şirketi ve transaction'ı içinde çalışır. */
export interface ExtensionContext {
  readonly companyId: string | undefined
  now(): Date
  readonly queries: QueryBus
}

export interface ContributionOptions {
  /** Büyük olan önce çalışır. Varsayılan 0. */
  readonly priority?: number
}

export interface PanelContribution<I> {
  /** Modül içinde benzersiz; tam kimlik `<modül>.<id>`. */
  readonly id: string
  readonly title: string
  /** Katkı yapan modülün kendi şablonu (`<modül>::…`). */
  readonly template: string
  /** Paneli görmek için gereken izin. */
  readonly permission: string
  /** Küçük olan önce gösterilir. Varsayılan 100. */
  readonly order?: number
  /** Şablon verisi; undefined dönerse panel gösterilmez. */
  load(input: I, ctx: ExtensionContext): Promise<Readonly<Record<string, unknown>> | undefined> | Readonly<Record<string, unknown>> | undefined
}

export interface ExtensionRegistry {
  /** Modülün kendi genişleme noktasını bildirir (adı modül önekiyle başlamalı). */
  declare(point: ExtensionPoint): void
  decide<I>(point: DecisionPoint<I>, handler: (input: I, ctx: ExtensionContext) => Decision | Promise<Decision>, options?: ContributionOptions): void
  provide<I, O>(
    point: ProviderPoint<I, O>,
    handler: (input: I, ctx: ExtensionContext) => O | undefined | Promise<O | undefined>,
    options?: ContributionOptions
  ): void
  panel<I>(slot: PanelSlot<I>, contribution: PanelContribution<I>): void
}

export interface RenderedPanel {
  /** `<modül>.<id>` */
  readonly id: string
  readonly title: string
  /** Sunucuda render edilmiş HTML (katkı yapan modülün şablonuyla). */
  readonly html: string
}
