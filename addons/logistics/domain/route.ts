/** Seferin uğradığı noktalar ve harita bağlantıları. Saf TypeScript, I/O yok. */

export interface RoutePoint {
  readonly kind: 'load' | 'unload'
  readonly place: string
  readonly address: string
  readonly contact: string
  /** Yalnızca işin kendi yükleme ve teslim noktasında bilinir */
  readonly on: string | null
  readonly time: string
  readonly orderNumber: string
}
export interface RouteOrder {
  readonly number: string
  readonly load: Omit<RoutePoint, 'kind' | 'orderNumber' | 'on'> & { readonly on: string }
  readonly stops: ReadonlyArray<Pick<RoutePoint, 'kind' | 'place' | 'address' | 'contact'>>
  readonly unload: Omit<RoutePoint, 'kind' | 'orderNumber'>
}

/**
 * İşlerin noktalarını tek sıraya koyar. Her işin kendi sırası (yükleme, duraklar, teslim) korunur; işler arasında günü
 * önce olan, aynı gün yükleme, sonra saati önce olan gelir. Günü girilmemiş teslim yükleme günü sayılır.
 */
export function tripRoute(orders: readonly RouteOrder[]): RoutePoint[] {
  const queues = orders.map((o) => {
    const last = o.unload.on ?? o.load.on
    const point = (p: RoutePoint, day: string) => ({ p, key: [day, p.kind === 'load' ? '0' : '1', p.time || '99:99'].join(' ') })
    return [
      point({ ...o.load, kind: 'load', orderNumber: o.number }, o.load.on),
      ...o.stops.map((s) => point({ ...s, on: null, time: '', orderNumber: o.number }, s.kind === 'load' ? o.load.on : last)),
      point({ ...o.unload, kind: 'unload', orderNumber: o.number }, last),
    ]
  })
  const route: RoutePoint[] = []
  for (;;) {
    const open = queues.filter((q) => q.length)
    if (!open.length) return route
    route.push(open.reduce((a, b) => (b[0]!.key < a[0]!.key ? b : a)).shift()!.p)
  }
}

/** Telefon tarayıcısında harita adresi en çok 3 ara nokta alır. */
const POINTS_PER_LINK = 5

const placesOf = (points: ReadonlyArray<Pick<RoutePoint, 'place' | 'address'>>) =>
  points.map((p) => [p.address, p.place].filter(Boolean).join(', ')).filter((p, i, all) => p && p !== all[i - 1])

/** Ekrana gömülen harita en çok 20 ara nokta alır. */
const MAX_EMBED_POINTS = 22

/** Sefer ekranına gömülen harita (Maps Embed API); anahtar yoksa ya da rota sığmıyorsa boş. */
export function mapEmbed(points: ReadonlyArray<Pick<RoutePoint, 'place' | 'address'>>, key: string): string {
  const places = placesOf(points)
  if (!key || places.length < 2 || places.length > MAX_EMBED_POINTS) return ''
  const query = new URLSearchParams({ key, origin: places[0]!, destination: places.at(-1)!, mode: 'driving', region: 'tr', language: 'tr' })
  if (places.length > 2) query.set('waypoints', places.slice(1, -1).join('|'))
  return `https://www.google.com/maps/embed/v1/directions?${query}`
}

/** Google Haritalar yol tarifi adresleri; uzun rota, son noktası sonrakinin ilk noktası olan bölümlere ayrılır. */
export function mapLinks(points: ReadonlyArray<Pick<RoutePoint, 'place' | 'address'>>): string[] {
  const places = placesOf(points)
  const links: string[] = []
  for (let i = 0; i < places.length - 1; i += POINTS_PER_LINK - 1) {
    const leg = places.slice(i, i + POINTS_PER_LINK)
    const query = new URLSearchParams({ api: '1', travelmode: 'driving', origin: leg[0]!, destination: leg.at(-1)! })
    if (leg.length > 2) query.set('waypoints', leg.slice(1, -1).join('|'))
    links.push(`https://www.google.com/maps/dir/?${query}`)
  }
  return links
}
