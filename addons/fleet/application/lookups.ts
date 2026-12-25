/** Plakayla araç, etkin araçlar ve isteğe bağlı modüllerin seçim listeleri. */
import { AuthorizationError } from '@atlas/kernel'
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetVehicleByPlate, ListActiveVehicles, ListOutsideChoices, type OutsideChoicesDto, type OutsideSource, type VehicleDto } from '../contracts/index.ts'
import { normalizePlate } from '../domain/plate.ts'
import type { FleetDeps } from './deps.ts'
import { toVehicle, visibleVehicle } from './vehicle.ts'

const READ = { permission: 'fleet.vehicle.read' } as const

export function lookupQueryHandlers({ t, s }: FleetDeps) {
  const byPlate: QueryHandlerRegistration<{ plate: string }, VehicleDto | null> = {
    query: GetVehicleByPlate,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const plate = normalizePlate(r.text('plate', { required: true, max: 30 }) ?? '')
      r.done()
      return { plate }
    },
    async handle({ plate }, ctx) {
      const row = await t.vehicles.findOne({ plate })
      return row && (await visibleVehicle(ctx))(row) ? toVehicle(row) : null
    },
  }
  const active: QueryHandlerRegistration<Record<string, never>, VehicleDto[]> = {
    query: ListActiveVehicles,
    access: READ,
    async handle(_input, ctx) {
      return (await t.vehicles.find({ status: 'active' }, { orderBy: [['plate', 'asc']] })).filter(await visibleVehicle(ctx)).map(toVehicle)
    },
  }
  const outside: QueryHandlerRegistration<{ source: OutsideSource }, OutsideChoicesDto> = {
    query: ListOutsideChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(partner|employee|department|asset)$/ }) ?? ''
      r.done()
      return { source: source as OutsideSource }
    },
    async handle({ source }) {
      const load = s.choices(source)
      if (!load) return { installed: false, options: [] }
      try {
        return { installed: true, options: await load() }
      } catch (error) {
        // O modülü görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır.
        if (error instanceof AuthorizationError) return { installed: true, options: [] }
        throw error
      }
    },
  }
  return [byPlate, active, outside]
}
