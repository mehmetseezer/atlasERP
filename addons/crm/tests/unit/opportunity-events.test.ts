/** Fırsatlar: dinlenen olaylar (üreten: atlas make:entity). */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { registerOpportunityEvents } from '../../infrastructure/adapters/opportunity-events.ts'

it('tüketici adları sabittir; dinlenen her olay manifestte bildirilir', () => {
  const found: string[][] = []
  registerOpportunityEvents({ register: (r) => void found.push([r.name, r.event.name]) })
  // Ad, tekrar korumasının anahtarıdır: değişirse eski olaylar yeniden işlenir.
  expect(found).toEqual([
    ['crm.opportunity-quotation-won', 'sales.quotation-won.v1'],
    ['crm.opportunity-quotation-lost', 'sales.quotation-lost.v1'],
  ])
  const manifest = JSON.parse(readFileSync(new URL('../../module.json', import.meta.url), 'utf8')) as {
    events: { subscribes: string[] }
  }
  expect(manifest.events.subscribes).toEqual(expect.arrayContaining(found.map(([, event]) => event)))
})
