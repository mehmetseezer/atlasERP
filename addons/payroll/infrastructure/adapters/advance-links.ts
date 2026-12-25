/** Avanslar: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListEmployees as HrListEmployees } from '@atlas/addon-hr/contracts'
import type { AdvanceLinks } from '../../application/advance-links.ts'

export const advanceLinks = (bus: () => QueryBus): AdvanceLinks => ({
  choices: {
    hrEmployee: async () =>
      (await bus().ask(HrListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
