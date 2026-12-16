import { afterEach, describe, expect, it } from 'vitest'
import { ConflictError, userPrincipal } from '@atlas/kernel'
import { auditDiff, defineCommand, defineQuery } from '@atlas/sdk'
import { createMessagingFixture } from './helpers.ts'

type Fixture = Awaited<ReturnType<typeof createMessagingFixture>>
let f: Fixture | undefined
afterEach(async () => {
  await f?.cleanup()
  f = undefined
})

const Rename = defineCommand<{ id: string; name: string; fail?: boolean }, void>('sales.rename.v1')
const Secret = defineQuery<void, string>('sales.secret.v1')

async function setup() {
  const fx = await createMessagingFixture({ audit: true })
  fx.bus.registerCommand('sales', {
    command: Rename,
    access: { permission: 'sales.order.confirm' },
    handle: (input, ctx) => {
      ctx.audit.resource('sales.order', input.id, auditDiff({ name: 'Eski', password: 'x' }, { name: input.name, password: 'y' }))
      if (input.fail) throw new ConflictError('kayıt değişmiş')
    },
  })
  fx.bus.registerQuery('sales', { query: Secret, access: { permission: 'sales.secret.read' }, handle: () => 's' })
  f = fx
  return fx
}

describe('bus audit', () => {
  it('başarılı command aynı transaction içinde kaynak ve redakte edilmiş farkla yazılır', async () => {
    const fx = await setup()
    await fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Rename, { id: 'o1', name: 'Yeni' }))
    const [row] = await fx.audit!.history({ resourceType: 'sales.order', resourceId: 'o1' })
    expect(row).toMatchObject({
      action: 'sales.rename.v1',
      outcome: 'success',
      companyId: 'c1',
      actorId: 'u-editor',
      correlationId: 'corr-1',
      changes: { name: { before: 'Eski', after: 'Yeni' }, password: '[redakte]' },
    })
  })

  it('başarısız command geri alınır ama "failed" kaydı kalır', async () => {
    const fx = await setup()
    await expect(fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Rename, { id: 'o1', name: 'X', fail: true }))).rejects.toThrow()
    const rows = await fx.audit!.history()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ outcome: 'failed', resourceId: 'o1', reason: expect.stringContaining('kayıt değişmiş') })
  })

  it('yetki reddi command ve query için "denied" olarak yazılır', async () => {
    const fx = await setup()
    const nobody = userPrincipal('u-nobody', { permissions: [] })
    await expect(fx.as(nobody, 'c1', () => fx.bus.dispatch(Rename, { id: 'o1', name: 'X' }))).rejects.toThrow()
    await expect(fx.as(nobody, 'c1', () => fx.bus.ask(Secret, undefined))).rejects.toThrow()
    const rows = await fx.audit!.history()
    expect(rows.map((r) => [r.action, r.outcome, r.reason])).toEqual([
      ['sales.secret.v1', 'denied', 'sales.secret.read'],
      ['sales.rename.v1', 'denied', 'sales.order.confirm'],
    ])
  })
})

describe('AuditService', () => {
  it('hash zinciri doğrulanır; tablo append-only', async () => {
    const fx = await setup()
    for (const name of ['A', 'B', 'C']) await fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Rename, { id: 'o1', name }))
    expect(await fx.audit!.verify(2)).toEqual({ checked: 3, brokenAt: null })
    await expect(fx.tx.transaction((u) => u.connection.run("UPDATE core_audit_log SET action = 'x'"))).rejects.toThrow(/append-only/)
    await expect(fx.tx.transaction((u) => u.connection.run('DELETE FROM core_audit_log'))).rejects.toThrow(/append-only/)
  })

  it('kayıt değiştirilirse doğrulama bozulan satırı bulur', async () => {
    const fx = await setup()
    for (const name of ['A', 'B', 'C']) await fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Rename, { id: 'o1', name }))
    await fx.tx.transaction(async (u) => {
      await u.connection.run('DROP TRIGGER core_audit_log_no_update')
      await u.connection.run("UPDATE core_audit_log SET actor_id = 'sahte' WHERE seq = 2")
    })
    expect(await fx.audit!.verify()).toEqual({ checked: 1, brokenAt: 2 })
  })
})
