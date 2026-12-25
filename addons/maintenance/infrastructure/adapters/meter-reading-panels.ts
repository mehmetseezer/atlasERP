/** Sayaç okumaları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { MeterPanel } from '../../contracts/index.ts'
import { FindMeterReadingsForPanel } from '../../application/meter-reading-panels.ts'

export function registerMeterReadingPanels(extensions: ExtensionRegistry): void {
  extensions.panel(MeterPanel, {
    id: 'meter-reading-meter-panel',
    title: 'Okumalar',
    template: 'maintenance::meter-readings/_panel',
    permission: 'maintenance.meter-reading.read',
    async load(input, ctx) {
      const value = input.meterId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindMeterReadingsForPanel, { field: 'meterId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
