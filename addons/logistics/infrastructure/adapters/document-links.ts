/** Belgeler: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListDrivers as FleetListDrivers, ListVehicles as FleetListVehicles } from '@atlas/addon-fleet/contracts'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import type { DocumentLinks } from '../../application/document-links.ts'

export const documentLinks = (bus: () => QueryBus): DocumentLinks => ({
  choices: {
    fleetVehicle: async () =>
      (await bus().ask(FleetListVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id })),
    fleetDriver: async () =>
      (await bus().ask(FleetListDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
  },
})
