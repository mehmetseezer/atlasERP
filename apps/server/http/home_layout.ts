/**
 * Ana sayfanın düzeni (ADR-0035): hangi bileşen, hangi sırada, hangi genişlikte. Kayıtlı düzen JSON'dur ve
 * tarayıcıdan gelir; okunan ve yazılan her düzen buradan geçer.
 */
import { ValidationError, __, dateLocale } from '@atlas/kernel'
import type { WidgetKind, WidgetSize } from '@atlas/sdk'

/** Host'un kendi bileşenleri modüllerin üç biçimine ek olarak şunları çizer */
export type HomeWidgetKind = WidgetKind | 'modules' | 'links' | 'recents'

export interface HomeWidget {
  readonly id: string
  readonly kind: HomeWidgetKind
  readonly size?: WidgetSize | undefined
  readonly suggest?: number | undefined
}
export interface HomeItem {
  readonly id: string
  readonly size: WidgetSize
  /** list: gösterilen satır */
  readonly rows?: number
  /** links: seçilen sayfaların adresleri */
  readonly links?: readonly string[]
}

export const MAX_WIDGETS = 30
export const MAX_LINKS = 24
export const ROW_CHOICES = [5, 10, 20] as const
const SIZES: Readonly<Record<HomeWidgetKind, readonly WidgetSize[]>> = {
  stat: ['small', 'medium'],
  list: ['medium', 'large'],
  chart: ['medium', 'large'],
  modules: ['medium', 'large'],
  links: ['small', 'medium', 'large'],
  recents: ['small', 'medium', 'large'],
}
/** Varsayılan sayfada en çok bu kadar sayı ve bu kadar liste ya da grafik önerilir */
const SUGGESTED = { stat: 8, other: 4 }
const ID = /^[a-z][a-z0-9_-]*\.[a-z][a-z0-9-]*$/
const PATH = /^\/(?!\/)[^\s\\]{0,300}$/

export const sizesOf = (widget: HomeWidget): readonly WidgetSize[] => SIZES[widget.kind]
const defaultSize = (widget: HomeWidget): WidgetSize => widget.size ?? (widget.kind === 'stat' ? 'small' : 'medium')

/** Bileşenin izin verdiği ayarlar; tanınmayan değer varsayılana döner. */
export function itemOf(widget: HomeWidget, input: { size?: unknown; rows?: unknown; links?: unknown } = {}): HomeItem {
  const size = sizesOf(widget).find((s) => s === input.size) ?? defaultSize(widget)
  const rows = ROW_CHOICES.find((n) => n === Number(input.rows)) ?? ROW_CHOICES[0]
  const links = Array.isArray(input.links) ? [...new Set(input.links.filter((l): l is string => typeof l === 'string' && PATH.test(l)))] : []
  return { id: widget.id, size, ...(widget.kind === 'list' ? { rows } : {}), ...(widget.kind === 'links' ? { links: links.slice(0, MAX_LINKS) } : {}) }
}

/** Kayıtlı düzenden kullanıcının görebildikleri. Kaldırılan modülün ya da alınan iznin bileşeni atlanır. */
export function readLayout(state: unknown, catalog: readonly HomeWidget[]): HomeItem[] | undefined {
  const items = (state as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) return undefined
  const known = new Map(catalog.map((w) => [w.id, w]))
  const found: HomeItem[] = []
  for (const raw of items as unknown[]) {
    const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const widget = known.get(String(input.id))
    if (!widget || found.some((i) => i.id === widget.id)) continue
    found.push(itemOf(widget, input))
  }
  return found.slice(0, MAX_WIDGETS)
}

/** Tarayıcıdan gelen düzen. Bilinmeyen bileşen hata değildir: iznin değiştiği ana denk gelmiş olabilir. */
export function parseLayout(text: string, catalog: readonly HomeWidget[]): HomeItem[] {
  let state: unknown
  try {
    state = JSON.parse(text)
  } catch {
    throw new ValidationError(__('Ana sayfa düzeni okunamadı.'))
  }
  const raw = (state as { items?: unknown } | null)?.items
  if (!Array.isArray(raw) || !raw.every((i) => i && typeof i === 'object' && ID.test(String((i as { id?: unknown }).id))))
    throw new ValidationError(__('Ana sayfa düzeni okunamadı.'))
  if (raw.length > MAX_WIDGETS) throw new ValidationError(__('Ana sayfaya en çok {MAX_WIDGETS} bileşen eklenebilir.', { MAX_WIDGETS }))
  return readLayout(state, catalog) ?? []
}

/** Düzenini değiştirmemiş kullanıcının sayfası: önce sayılar, sonra liste ve grafikler, en sonda host bileşenleri. */
export function defaultLayout(catalog: readonly HomeWidget[]): HomeItem[] {
  const suggested = catalog.filter((w) => w.suggest !== undefined).sort((a, b) => a.suggest! - b.suggest! || a.id.localeCompare(b.id))
  const own = suggested.filter((w) => w.id.startsWith('platform.'))
  const fromModules = suggested.filter((w) => !own.includes(w))
  const items = [
    ...fromModules.filter((w) => w.kind === 'stat').slice(0, SUGGESTED.stat),
    ...fromModules.filter((w) => w.kind !== 'stat').slice(0, SUGGESTED.other),
    ...own,
  ].map((w) => itemOf(w))
  // Yarım genişlikteki kutular tek sayıdaysa sonuncusu satırı doldurur.
  const halves = items.filter((i) => i.size === 'medium')
  return halves.length % 2 ? items.map((i) => (i === halves.at(-1) ? { ...i, size: 'large' as const } : i)) : items
}

const TZ = process.env.ATLAS_DISPLAY_TZ ?? 'Europe/Istanbul'
/** "Günaydın" ve bugünün tarihi */
export function greeting(now: Date): { text: string; date: string } {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(now))
  const text = hour < 5 ? __('İyi geceler') : hour < 12 ? __('Günaydın') : hour < 18 ? __('İyi günler') : hour < 23 ? __('İyi akşamlar') : __('İyi geceler')
  return { text, date: new Intl.DateTimeFormat(dateLocale(), { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }).format(now) }
}
