/** Stok dönem kilidi (Modül Kitapçığı stock, iş kuralı 9 ve "Değerleme" > Dönem kilitleri). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface PeriodLockDto {
  readonly id: string
  /** YYYY-AA; bu ay ve öncesine hareket yazılamaz */
  readonly period: string
  readonly lockedBy: string | null
  readonly lockedAt: string
  /** Yalnızca son kilit, o ayın maliyet kapanışı yapılmadıysa açılır */
  readonly canUnlock: boolean
}

/** İzin: stock.valuation.read */
export const ListStockPeriodLocks = defineQuery<Record<string, never>, PeriodLockDto[]>('stock.list-period-locks.v1')
/** İzin: stock.valuation.close. Yalnızca bitmiş ay kilitlenir. */
export const LockStockPeriod = defineCommand<{ readonly period: string }, PeriodLockDto>('stock.lock-period.v1')
/** İzin: stock.valuation.close */
export const UnlockStockPeriod = defineCommand<{ readonly period: string }, void>('stock.unlock-period.v1')
