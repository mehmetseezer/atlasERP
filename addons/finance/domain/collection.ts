/**
 * Tahsilat takibi kuralları (ADR-0081): vadesi geçmiş alacağı olan müşterinin durumu son görüşmeden ve o günden sonra
 * gelen paradan bulunur. Saf TypeScript: I/O yok.
 */
import { Money } from '@atlas/kernel'

export const COLLECTION_CHANNELS = ['call', 'email', 'visit', 'message'] as const
export type CollectionChannel = (typeof COLLECTION_CHANNELS)[number]
/** `reminded`: hatırlatma gönderildi, `follow_up`: görüşüldü, yeniden aranacak */
export const COLLECTION_RESULTS = ['promised', 'reminded', 'unreachable', 'disputed', 'follow_up'] as const
export type CollectionResult = (typeof COLLECTION_RESULTS)[number]

/** `broken`: söz günü geçti para gelmedi, `new`: hiç görüşülmedi, `due`: yeniden arama günü geldi */
export type CollectionState = 'broken' | 'new' | 'due' | 'promised' | 'disputed' | 'waiting'
const ORDER: readonly CollectionState[] = ['broken', 'due', 'new', 'disputed', 'promised', 'waiting']

export interface LastTalk {
  readonly result: CollectionResult
  readonly promiseDate: string
  readonly promiseAmount: string
  readonly followUpOn: string
  /** Görüşmeden sonra müşteriden gelen tahsilat, çek ve senet (TL) */
  readonly paidSince: Money
}

export const promiseKept = (t: Pick<LastTalk, 'promiseAmount' | 'paidSince'>): boolean =>
  t.paidSince.compare(Money.parse(t.promiseAmount || '0', t.paidSince.currency)) >= 0

export function collectionState(last: LastTalk | undefined, today: string): CollectionState {
  if (!last) return 'new'
  if (last.result === 'promised') {
    // Söz tutuldu ama gecikmiş borç duruyorsa kalanı için yeniden görüşülür.
    if (promiseKept(last)) return 'due'
    return last.promiseDate < today ? 'broken' : 'promised'
  }
  if (last.followUpOn <= today) return 'due'
  return last.result === 'disputed' ? 'disputed' : 'waiting'
}

/** Bugün aranması gereken müşteri */
export const needsCall = (state: CollectionState): boolean => state === 'broken' || state === 'due' || state === 'new'

/** Önce sözünü tutmayanlar, sonra günü gelenler; aynı durumda tutarı büyük olan önce. */
export const byUrgency = (a: { state: CollectionState; overdue: Money }, b: { state: CollectionState; overdue: Money }): number =>
  ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.overdue.compare(a.overdue)
