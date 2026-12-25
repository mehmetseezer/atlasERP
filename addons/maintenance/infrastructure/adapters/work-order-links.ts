/** Bakım iş emirleri: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import type { WorkOrderLinks } from '../../application/work-order-links.ts'

export const workOrderLinks = (bus: () => QueryBus): WorkOrderLinks => ({
  choices: {
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
  },
})
