import { describe, expect, it } from 'vitest'
import { DomainError, userPrincipal } from '@atlas/kernel'
import { ExecutionContext } from '@atlas/core-kernel'
import { allow, defineDecisionPoint, definePanelSlot, defineProviderPoint, deny, type QueryBus } from '@atlas/sdk'
import { ExtensionRegistry } from '../src/index.ts'

const CanShip = defineDecisionPoint<{ transferId: string }>('stock.can-ship')
const Numbering = defineProviderPoint<{ date: string }, string>('finance.invoice-numbering')
const Panel = definePanelSlot<{ invoiceId: string }>('finance.invoice-panel')
const queries = {} as QueryBus

function setup() {
  const context = new ExecutionContext()
  const reg = new ExtensionRegistry({ context })
  const run = <T>(fn: () => Promise<T>) => context.run({ companyId: 'c1' }, fn)
  return { reg, run }
}

describe('ExtensionRegistry', () => {
  it('karar noktası: katkı yoksa izin, ilk "hayır" gerekçesiyle döner', async () => {
    const { reg, run } = setup()
    reg.declare('stock', CanShip)
    const access = reg.accessFor('stock', queries)
    expect(await run(() => access.check(CanShip, { transferId: 't1' }))).toEqual({ allow: true })
    const seen: string[] = []
    reg.contribute('edocument', CanShip, () => (seen.push('edocument'), allow))
    reg.contribute(
      'quality',
      CanShip,
      (input, ctx) => (
        seen.push(`quality:${ctx.companyId}`),
        deny(`Muayene bekleniyor: ${(input as { transferId: string }).transferId}`)
      ),
      {
        priority: 10,
      }
    )
    expect(await run(() => access.check(CanShip, { transferId: 't1' }))).toEqual({
      allow: false,
      reason: 'Muayene bekleniyor: t1',
    })
    expect(seen).toEqual(['quality:c1'])
    await expect(run(() => access.require(CanShip, { transferId: 't1' }))).rejects.toBeInstanceOf(DomainError)
  })

  it('sağlayıcı noktası: öncelikli ve değer dönen ilk katkı', async () => {
    const { reg, run } = setup()
    reg.declare('finance', Numbering)
    const access = reg.accessFor('finance', queries)
    expect(await run(() => access.provide(Numbering, { date: '2026-06-01' }))).toBeUndefined()
    reg.contribute('a', Numbering, () => 'A-1')
    reg.contribute('edocument', Numbering, () => undefined, { priority: 5 })
    expect(await run(() => access.provide(Numbering, { date: '2026-06-01' }))).toBe('A-1')
    reg.contribute('b', Numbering, () => 'B-1', { priority: 1 })
    expect(await run(() => access.collect(Numbering, { date: '2026-06-01' }))).toEqual(['B-1', 'A-1'])
    await expect(run(() => reg.accessFor('a', queries).collect(Numbering, { date: '2026-06-01' }))).rejects.toThrow(/kendi/)
  })

  it('yalnızca sahip çalıştırır ve bildirir; tür uyuşmazlığı reddedilir', async () => {
    const { reg, run } = setup()
    expect(() => reg.declare('sales', CanShip)).toThrow(/önek/)
    reg.declare('stock', CanShip)
    expect(() => reg.declare('stock', CanShip)).toThrow(/zaten/)
    await expect(run(() => reg.accessFor('sales', queries).check(CanShip, { transferId: 'x' }))).rejects.toThrow(
      /kendi/
    )
    expect(() =>
      reg.panel('quality', definePanelSlot('stock.can-ship'), {
        id: 'p',
        title: 'P',
        template: 'quality::p',
        permission: 'x',
        load: () => ({}),
      })
    ).toThrow(/decision/)
    reg.contribute('quality', CanShip, () => ({}) as never)
    await expect(run(() => reg.accessFor('stock', queries).check(CanShip, { transferId: 'x' }))).rejects.toThrow(
      /geçerli bir karar/
    )
  })

  it('paneller izne göre süzülür, sıralanır; hata veren panel gizlenir; sahip kaldırılınca katkı gider', async () => {
    const { reg, run } = setup()
    reg.declare('finance', Panel)
    reg.panel('edocument', Panel, {
      id: 'status',
      title: 'e-Belge',
      template: 'edocument::panels/status',
      permission: 'edocument.read',
      order: 20,
      load: (i) => ({ id: (i as { invoiceId: string }).invoiceId }),
    })
    reg.panel('accounting', Panel, {
      id: 'entry',
      title: 'Muhasebe',
      template: 'accounting::panels/entry',
      permission: 'accounting.read',
      order: 10,
      load: () => ({ n: 1 }),
    })
    reg.panel('sales', Panel, {
      id: 'none',
      title: 'Yok',
      template: 'sales::p',
      permission: 'sales.read',
      load: () => undefined,
    })
    reg.panel('broken', Panel, {
      id: 'err',
      title: 'Hata',
      template: 'broken::p',
      permission: 'x.read',
      load: () => {
        throw new Error('patladı')
      },
    })
    expect(() =>
      reg.panel('hr', Panel, {
        id: 'x',
        title: 'X',
        template: 'payroll::x',
        permission: 'p',
        load: () => ({}),
      })
    ).toThrow(/kendi görünümü/)
    const errors: string[] = []
    const user = userPrincipal('u', {
      permissions: ['edocument.read', 'accounting.read', 'sales.read', 'x.read'],
    })
    const load = (p = user) =>
      run(() =>
        reg.loadPanels(
          'finance.invoice-panel',
          { invoiceId: 'i1' },
          {
            principal: p,
            can: async (pr, perm) => pr.permissions?.includes(perm) ?? false,
            queries,
            onError: (panel) => errors.push(panel),
          }
        )
      )
    expect((await load()).map((p) => [p.id, p.data])).toEqual([
      ['accounting.entry', { n: 1 }],
      ['edocument.status', { id: 'i1' }],
    ])
    expect(errors).toEqual(['broken.err'])
    expect((await load(userPrincipal('v', { permissions: ['edocument.read'] }))).map((p) => p.id)).toEqual([
      'edocument.status',
    ])
    reg.removeOwner('edocument')
    expect(reg.points()).toEqual([
      {
        name: 'finance.invoice-panel',
        owner: 'finance',
        kind: 'panel',
        contributors: ['accounting', 'broken', 'sales'],
      },
    ])
  })
})
