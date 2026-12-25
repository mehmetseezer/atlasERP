/**
 * Sayaç okuması: gösterge sayaç değişince ya da sıfırlanınca başa döner, toplam çalışma sürer. Planların eşiği toplam
 * üzerinden izlenir (D365 Asset Management'taki sayaç sıfırlama davranışı).
 */
import { format, parse, QTY } from './decimal.ts'

export interface Reading {
  readonly value: string
  readonly total: string
}

/** Göstergenin geriye gitmesi yalnızca sayaç değiştiğinde olur; değilse `undefined`. */
export function totalAfter(previous: Reading | undefined, value: string, replaced: boolean): string | undefined {
  const now = parse(value, QTY)
  if (!previous) return format(now, QTY)
  const total = parse(previous.total, QTY)
  if (replaced) return format(total + now, QTY)
  const before = parse(previous.value, QTY)
  return now < before ? undefined : format(total + now - before, QTY)
}
