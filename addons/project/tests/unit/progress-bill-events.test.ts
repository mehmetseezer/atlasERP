/** Hakedişler: dinlenen olaylar (üreten: atlas make:entity). */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { registerProgressBillEvents } from '../../infrastructure/adapters/progress-bill-events.ts'

it('tüketici adları sabittir; dinlenen her olay manifestte bildirilir', () => {
  const found: string[][] = []
  registerProgressBillEvents({ register: (r) => void found.push([r.name, r.event.name]) })
  // Ad, tekrar korumasının anahtarıdır: değişirse eski olaylar yeniden işlenir.
  expect(found).toEqual([
    ['project.progress-bill-approval-granted', 'base.approval-granted.v1'],
    ['project.progress-bill-approval-rejected', 'base.approval-rejected.v1'],
    ['project.progress-bill-approval-withdrawn', 'base.approval-withdrawn.v1'],
  ])
  const manifest = JSON.parse(readFileSync(new URL('../../module.json', import.meta.url), 'utf8')) as {
    events: { subscribes: string[] }
  }
  expect(manifest.events.subscribes).toEqual(expect.arrayContaining(found.map(([, event]) => event)))
})
