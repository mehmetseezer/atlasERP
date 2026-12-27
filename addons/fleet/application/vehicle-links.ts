/**
 * Araçlar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/vehicle-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetVehicleLinked, ListVehicleLinkChoices } from '../contracts/index.ts'
import { visibleVehicle, type VehicleRow } from './vehicle.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type VehicleLinkSource = 'baseUser'
export interface VehicleLinks {
  readonly choices: Readonly<Record<VehicleLinkSource, () => Promise<LinkOption[]>>>
  linked(row: VehicleRow): Promise<Array<{ label: string; value: string }>>
}

const READ = { permission: 'fleet.vehicle.read' } as const

export function vehicleLinkQueryHandlers(table: ScopedTable<VehicleRow>, links: VehicleLinks) {
  const choices: QueryHandlerRegistration<{ source: VehicleLinkSource }, LinkOption[]> = {
    query: ListVehicleLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as VehicleLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  const linked: QueryHandlerRegistration<{ id: string }, Array<{ label: string; value: string }>> = {
    query: GetVehicleLinked,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleVehicle(ctx))(row)) throw new NotFoundError(__('Araç bulunamadı.'))
      return links.linked(row)
    },
  }
  return [choices, linked]
}
