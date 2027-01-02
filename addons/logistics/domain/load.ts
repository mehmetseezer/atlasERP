/** Seferin yükü ve çakışan seferler. Saf TypeScript, I/O yok. */

export interface LoadedOrder {
  readonly loadOn: string
  readonly unloadOn: string | null
  readonly weightKg: string | null
}

/** Araçta aynı günde bulunan en çok yük (kg). Teslim günü gelen yük o gün yerini yeni yüke bırakır. */
export function peakWeight(orders: readonly LoadedOrder[]): number {
  const aboard = (day: string) => orders.reduce((sum, o) => (o.loadOn <= day && (o.loadOn === day || (o.unloadOn ?? o.loadOn) > day) ? sum + Number(o.weightKg ?? 0) : sum), 0)
  return orders.reduce((most, o) => Math.max(most, aboard(o.loadOn)), 0)
}

export interface TripSpan {
  readonly status: string
  readonly departsOn: string
  readonly returnsOn: string | null
}

/** İki seferin günleri çakışıyor mu? Yoldaki sefer, bitiş günü geçse de bugün sürüyordur. */
export function overlaps(a: TripSpan, b: TripSpan, today: string): boolean {
  const end = (x: TripSpan) => {
    const planned = x.returnsOn ?? x.departsOn
    return x.status === 'on_road' && planned < today ? today : planned
  }
  return a.departsOn <= end(b) && b.departsOn <= end(a)
}
