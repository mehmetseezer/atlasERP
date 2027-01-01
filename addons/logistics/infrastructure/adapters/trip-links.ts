/** Seferler: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListDrivers as FleetListDrivers, ListVehicles as FleetListVehicles } from '@atlas/addon-fleet/contracts'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import { ListVendorBills as FinanceListVendorBills } from '@atlas/addon-finance/contracts'
import type { TripLinks } from '../../application/trip-links.ts'

export const tripLinks = (bus: () => QueryBus): TripLinks => ({
  choices: {
    fleetVehicle: async () =>
      (await bus().ask(FleetListVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id })),
    fleetDriver: async () =>
      (await bus().ask(FleetListDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    financeVendorBill: async () =>
      (await bus().ask(FinanceListVendorBills, {})).map((d) => ({ value: d.id, label: [d.number, d.partnerName].filter(Boolean).join(' · ') || d.id })),
  },
})
