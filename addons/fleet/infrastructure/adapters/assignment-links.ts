/** Sürücü atamaları: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import type { AssignmentLinks } from '../../application/assignment-links.ts'

export const assignmentLinks = (bus: () => QueryBus): AssignmentLinks => ({
  choices: {
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
  },
})
