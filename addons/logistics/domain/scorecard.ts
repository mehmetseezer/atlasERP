/** Nakliyecinin teslim karnesi. Saf TypeScript, I/O yok. */
export interface DeliveredOrder {
  readonly unloadOn: string | null
  readonly deliveredOn: string
  /** Duraklardan ya da son teslimden biri eksik, hasarlı ya da reddedilmiş */
  readonly problem: boolean
}
export interface Score {
  readonly deliveries: number
  /** Teslim günü yazılmış teslimatların zamanında olanı, yüzde; gün yazılmamışsa null */
  readonly onTimePercent: number | null
  readonly problems: number
}

export function score(orders: readonly DeliveredOrder[]): Score {
  const dated = orders.filter((o) => o.unloadOn)
  return {
    deliveries: orders.length,
    onTimePercent: dated.length ? Math.round((dated.filter((o) => o.deliveredOn <= o.unloadOn!).length * 100) / dated.length) : null,
    problems: orders.filter((o) => o.problem).length,
  }
}
