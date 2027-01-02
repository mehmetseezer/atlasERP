/** Şoförün telefonundan paylaştığı son konum (ADR-0080). Geçmiş tutulmaz; sefer kapanınca silinir. */
import { ConflictError, __ } from '@atlas/kernel'
import type { TripPositionDto } from '../contracts/index.ts'
import { invalid } from './rules.ts'
import type { TripRow } from './trip.ts'

export const NO_POSITION = { position_lat: null, position_lng: null, position_at: null } as const

export const positionOf = (trip: Pick<TripRow, 'position_lat' | 'position_lng' | 'position_at'>): TripPositionDto | null =>
  trip.position_lat && trip.position_lng && trip.position_at ? { lat: trip.position_lat, lng: trip.position_lng, at: trip.position_at } : null

export function positionPatch(trip: Pick<TripRow, 'status'>, lat: string, lng: string, now: string): Partial<TripRow> {
  if (trip.status !== 'on_road') throw new ConflictError(__('Konum, yola çıktığınızı bildirdikten sonra paylaşılır.'))
  if (Math.abs(Number(lat)) > 90) throw invalid('lat', __('geçerli bir konum değil'))
  if (Math.abs(Number(lng)) > 180) throw invalid('lng', __('geçerli bir konum değil'))
  return { position_lat: lat, position_lng: lng, position_at: now }
}
