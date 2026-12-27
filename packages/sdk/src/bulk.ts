/**
 * Listede seçilen kayıtlara toplu işlem (ADR-0023). Yeni bir toplu komut yoktur: her kayıt, tekli düğmenin
 * komutuyla ve kendi işleminde çalışır; izin, görünürlük, sürüm, onay ve denetim kaydı tekli işlemle aynıdır.
 * Yapılamayan kayıt öbürlerini durdurmaz, nedeniyle listelenir.
 */
import { AuthorizationError, ConcurrencyError, isAtlasError, ValidationError, type AtlasError, __ } from '@atlas/kernel'
import { GRID_PAGE_SIZES } from './grid.ts'

export interface BulkPick {
  readonly id: string
  /** Kaydın listede görünen sürümü: arada değişen kayıt atlanır */
  readonly version: number
}
export interface BulkFailure {
  readonly id: string
  readonly message: string
}
export interface BulkResult {
  readonly done: number
  readonly failed: readonly BulkFailure[]
}

const PICK = 'pick_'
/** Seçim ekrandaki sayfayla sınırlıdır. */
export const BULK_MAX = GRID_PAGE_SIZES.at(-1)!

/** Formdaki `pick_<kimlik>=<sürüm>` alanları */
export function bulkPicks(body: Readonly<Record<string, unknown>>): BulkPick[] {
  const picks = Object.entries(body).flatMap(([key, value]) => {
    const version = Number(value)
    return key.startsWith(PICK) && key.length > PICK.length && Number.isSafeInteger(version) && version > 0 ? [{ id: key.slice(PICK.length), version }] : []
  })
  if (!picks.length) throw new ValidationError(__('Listeden en az bir kayıt seçin.'), [])
  if (picks.length > BULK_MAX) throw new ValidationError(__('Bir seferde en çok {BULK_MAX} kayıt seçilebilir.', { BULK_MAX }), [])
  return picks
}

function reason(error: unknown, labels: Readonly<Record<string, string>>): string {
  if (error instanceof ConcurrencyError) return __('Liste açıldıktan sonra değiştirilmiş; listeyi yenileyip tekrar deneyin.')
  if (error instanceof ValidationError && error.issues.length) return error.issues.map((i) => `${labels[i.path] ?? i.path}: ${i.message}`).join('; ')
  return (error as AtlasError).publicMessage
}

/**
 * Seçilen kayıtlarda komutu sırayla çalıştırır. Beklenen hatalar kayda yazılır; yetki hatası ve beklenmeyen hata
 * bütün kayıtlarda aynı olacağından ilk kayıtta fırlatılır, sonrakilerde kayda yazılır (tamamlananlar kaybolmasın).
 */
export async function runBulk(picks: readonly BulkPick[], run: (pick: BulkPick) => Promise<unknown>, labels: Readonly<Record<string, string>> = {}): Promise<BulkResult> {
  const failed: BulkFailure[] = []
  for (const [i, pick] of picks.entries()) {
    try {
      await run(pick)
    } catch (error) {
      const expected = isAtlasError(error)
      if (i === 0 && (!expected || error instanceof AuthorizationError)) throw error
      failed.push({ id: pick.id, message: expected ? reason(error, labels) : __('Beklenmeyen bir hata oluştu; kaydı açıp tekrar deneyin.') })
    }
  }
  return { done: picks.length - failed.length, failed }
}

const LIST_KEYS = ['qf', 'q', 'page', 'perPage', 'mine', 'open'] as const
/** Listenin süzgeci ve sayfası; işlemden sonra aynı görünüme dönülür. */
export function listState(query: Readonly<Record<string, unknown>>): string {
  const out = new URLSearchParams()
  for (const key of LIST_KEYS) if (typeof query[key] === 'string' && query[key]) out.set(key, query[key].slice(0, 200))
  return out.toString()
}
/** `?done=3`: listede gösterilen sonuç; toplu işlem yapılmadıysa '' */
export const bulkMessage = (query: Readonly<Record<string, unknown>>): string =>
  typeof query.done === 'string' && /^\d{1,3}$/.test(query.done) ? __('{done} kayıtta işlem yapıldı.', { done: query.done }) : ''
