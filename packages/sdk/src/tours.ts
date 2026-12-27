import { ValidationError, __, translated } from '@atlas/kernel'

/**
 * Tanıtım turu (ADR-0062). Modül metinlerini `resources/tours.json` dosyasında verir; dosya yoksa tur sayfanın ortak
 * parçalarından (aşağıdaki liste) kendiliğinden kurulur. Seçiciler ve ortak metinler tarayıcıdadır (packages/ui tour_steps.js).
 */
export const TOUR_PARTS = translated({
  new: 'Yeni kayıt düğmesi',
  filter: 'Hızlı süzgeç',
  views: 'Görünüm seçici',
  columns: 'Sütun ayarları',
  headers: 'Sütun başlıkları',
  bulk: 'Toplu seçim',
  pager: 'Sayfa numaraları ve CSV',
  period: 'Dönem seçimi',
  tiles: 'Özet kutuları',
  chart: 'Grafik',
  board: 'Pano sütunları',
  calendar: 'Takvim',
  save: 'Kaydet simgesi',
  commands: 'İşlem düğmeleri',
  steps: 'Durum adımları',
  panel: 'Bilgi bölmesi',
  menu: 'Sol menü',
  modules: 'Modül seçici',
  pin: 'Sekmeye sabitleme',
  notifications: 'Bildirimler',
  help: 'Tur düğmesi',
} as const)
export type TourPart = keyof typeof TOUR_PARTS

export interface TourStep {
  /**
   * Ortak parça (`TOUR_PARTS`), form alanı (`field:<ad>`), üzerinde bu yazan düğme, bağlantı ya da başlık
   * (`text:<yazı>`) veya şablondaki `data-tour="<ad>"` işareti (`mark:<ad>`). Ekranda yoksa adım atlanır.
   */
  readonly target: string
  readonly title: string
  readonly text: string
}

export interface PageTour {
  /** Sayfanın ne işe yaradığı */
  readonly text?: string
  readonly steps?: readonly TourStep[]
}

export interface ModuleTours {
  /** Modülün başlangıç sayfasındaki turun ilk metni */
  readonly module?: string
  /** Modül içindeki route adına göre (ör. `orders.index`) */
  readonly pages: Readonly<Record<string, PageTour>>
}

export const MAX_TOUR_STEPS = 12
const PAGE = /^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*$/
const TARGET = /^(?:field:[A-Za-z][A-Za-z0-9_.-]{0,60}|mark:[a-z][a-z0-9-]{0,60}|text:\S.{0,79})$/
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function only(value: Record<string, unknown>, keys: readonly string[], at: string): void {
  const extra = Object.keys(value).find((key) => !keys.includes(key))
  if (extra) throw new ValidationError(__('{at}: bilinmeyen alan "{extra}".', { at, extra }))
}

function sentence(value: unknown, at: string, max: number): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) throw new ValidationError(__('{at} boş olamaz.', { at }))
  if (text.length > max) throw new ValidationError(__('{at} en çok {max} karakter olabilir.', { at, max }))
  return text
}

function readStep(value: unknown, at: string): TourStep {
  if (!isRecord(value)) throw new ValidationError(__('{at} okunamadı.', { at }))
  only(value, ['target', 'title', 'text'], at)
  const target = typeof value.target === 'string' ? value.target.trim() : ''
  if (!Object.hasOwn(TOUR_PARTS, target) && !TARGET.test(target)) throw new ValidationError(__('{at}: gösterilecek yer seçilmemiş ya da tanınmıyor: "{target}".', { at, target }))
  return { target, title: sentence(value.title, __('{at} başlığı', { at }), 80), text: sentence(value.text, `${at} metni`, 400) }
}

/** Dosyadan ya da tur düzenleyicisinden gelen tanımı denetler; boş sayfalar düşer. */
export function readTours(value: unknown): ModuleTours {
  if (!isRecord(value)) throw new ValidationError(__('Tanıtım turu okunamadı.'))
  only(value, ['module', 'pages'], __('Tanıtım turu'))
  if (value.pages !== undefined && !isRecord(value.pages)) throw new ValidationError(__('Tanıtım turunun sayfaları okunamadı.'))
  const pages: Record<string, PageTour> = {}
  for (const [name, page] of Object.entries(value.pages ?? {})) {
    if (!PAGE.test(name) || !isRecord(page)) throw new ValidationError(__('Tanıtım turu: "{name}" sayfası okunamadı.', { name }))
    only(page, ['text', 'steps'], name)
    if (page.steps !== undefined && !Array.isArray(page.steps)) throw new ValidationError(__('{name}: adımlar okunamadı.', { name }))
    const steps = ((page.steps ?? []) as unknown[]).map((step, i) => readStep(step, __('{name}, {value}. adım', { name, value: i + 1 })))
    if (steps.length > MAX_TOUR_STEPS) throw new ValidationError(__('{name}: turda en çok {MAX_TOUR_STEPS} adım olabilir.', { name, MAX_TOUR_STEPS }))
    const text = page.text === undefined || page.text === '' ? undefined : sentence(page.text, __('{name} tanıtımı', { name }), 600)
    if (text === undefined && !steps.length) continue
    pages[name] = { ...(text ? { text } : {}), ...(steps.length ? { steps } : {}) }
  }
  const module = value.module === undefined || value.module === '' ? undefined : sentence(value.module, __('Modül tanıtımı'), 600)
  return { ...(module ? { module } : {}), pages }
}
