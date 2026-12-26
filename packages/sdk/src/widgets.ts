import type { QueryBus } from './messages.ts'
import type { ChartLook } from './page.ts'
import type { StateTone } from './process.ts'

/**
 * Ana sayfa bileşenleri (ADR-0035). Modül, bileşenini `ctx.widgets.define()` ile bildirir; kullanıcı ana sayfasını
 * görebildiği bileşenlerden kurar. Modül HTML üretmez, veriyi aşağıdaki biçimlerden biriyle döndürür; çizimi host yapar.
 */
export type WidgetKind = 'stat' | 'list' | 'chart'
/** Geniş ekranda satırın çeyreği, yarısı ya da tamamı */
export type WidgetSize = 'small' | 'medium' | 'large'

/** Tek sayı */
export interface StatWidget {
  readonly value: string
  readonly suffix?: string
  /** Sayının altındaki kısa açıklama */
  readonly note?: string
  /** Dikkat isteyen durumda kenar şeridi */
  readonly tone?: 'success' | 'warning' | 'danger' | undefined
  readonly href?: string
}
export interface ListWidgetItem {
  readonly title: string
  readonly href?: string
  readonly detail?: string
  readonly badge?: { readonly text: string; readonly tone: StateTone } | undefined
  /** Sağdaki değer: tarih ya da tutar */
  readonly note?: string
  /** Değer kırmızı gösterilir (geciken) */
  readonly late?: boolean
}
export interface ListWidget {
  /** Bütün satırlar; kullanıcının seçtiği kadarı gösterilir */
  readonly items: readonly ListWidgetItem[]
  /** Satır yokken yazılan metin */
  readonly empty?: string
  /** Listenin tamamı */
  readonly href?: string
}
export interface ChartWidget {
  readonly look: ChartLook
  readonly items: ReadonlyArray<{ readonly label: string; readonly value: number; readonly text: string; readonly href?: string }>
  readonly empty?: string
  readonly href?: string
}
export interface WidgetContents {
  readonly stat: StatWidget
  readonly list: ListWidget
  readonly chart: ChartWidget
}

export interface WidgetContext {
  /** Kullanıcının yetkisiyle okur; aynı sayfadaki aynı sorgu bir kez çalışır */
  readonly queries: QueryBus
  readonly userId: string | undefined
  /** Yerel gün (YYYY-AA-GG) */
  readonly today: string
  can(permission: string): Promise<boolean>
  /** Modülün kendi route adından URL üretir */
  url(routeName: string, params?: Readonly<Record<string, string | number>>): string
}

export interface WidgetDefinition<K extends WidgetKind = WidgetKind> {
  /** Modül içinde benzersiz; tam kimlik '<modül>.<id>' olur ve kullanıcının düzeninde saklanır, değiştirilmez */
  readonly id: string
  readonly kind: K
  readonly title: string
  /** Bileşen listesinde görünür: ne gösterdiği */
  readonly description: string
  readonly icon: string
  /** Bileşeni görmek için gereken izinler (hepsi); sorgular kendi iznini ayrıca denetler */
  readonly permission: string | readonly string[]
  /** Varsayılan genişlik; verilmezse sayı küçük, öbürleri orta */
  readonly size?: WidgetSize
  /** Düzenini değiştirmemiş kullanıcının sayfasındaki sıra; verilmezse yalnızca bileşen listesinde bulunur */
  readonly suggest?: number
  /** Karşılama alanındaki özet: listede geciken satır sayısının, sayıda değerin yanına yazılır ("geciken görev"); sıfırsa görünmez */
  readonly brief?: string
  load(ctx: WidgetContext): Promise<WidgetContents[K]>
}

/** Karşılama alanındaki hızlı işlem düğmesi. İzni route'unun iznidir. */
export interface QuickAction {
  readonly label: string
  /** Modülün kendi route adı: 'orders.new' */
  readonly route: string
  /** Küçük olan önce; en çok ikisi gösterilir */
  readonly order: number
}

export interface WidgetRegistry {
  define<K extends WidgetKind>(definition: WidgetDefinition<K>): void
  action(action: QuickAction): void
}

/** "1234.5" → "1.234,50" (tutar metni sayıya çevrilmeden biçimlenir) */
export function widgetMoney(value: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value)
  if (!m) return value
  return `${m[1]}${m[2]!.replace(/\B(?=(\d{3})+$)/g, '.')},${(m[3] ?? '').slice(0, 2).padEnd(2, '0')}`
}
/** "2026-03-15" → "15.03.2026" */
export const widgetDate = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
/** Sıfırdan büyükse dikkat rengi */
export const widgetAlarm = (count: number, tone: 'warning' | 'danger'): 'warning' | 'danger' | undefined => (count > 0 ? tone : undefined)
