import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { userPrincipal } from '@atlas/kernel'
import { ExecutionContext, FixedClock, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { ApiTokenStore, AuditService, PermissionRegistry, hashApiToken } from '../src/index.ts'

let dir: string
let db: SqliteDatabaseManager
let clock: FixedClock
let context: ExecutionContext
let tx: TransactionManager
let store: ApiTokenStore

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-token-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  clock = new FixedClock('2026-06-01T10:00:00.000Z')
  const ids = new UlidGenerator(clock)
  context = new ExecutionContext({ clock, ids })
  tx = new TransactionManager({ database: db, context, ids })
  const permissions = new PermissionRegistry()
  permissions.define({ name: 'sales.order.read', owner: 'sales' })
  permissions.define({ name: 'sales.order.create', owner: 'sales' })
  store = new ApiTokenStore({ tx, context, ids, permissions, audit: new AuditService({ tx, context, ids }) })
})

afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const asAli = <T>(fn: () => Promise<T>) =>
  context.run({ principal: userPrincipal('u-ali'), companyId: 'c1', correlationId: 'c' }, fn)

describe('ApiTokenStore (PDF 8.5)', () => {
  it('tokenı bir kez verir, yalnızca özetini saklar ve doğrular', async () => {
    const { token, info } = await asAli(() =>
      store.issue({
        userId: 'u-ali',
        companyId: 'c1',
        name: 'Entegrasyon',
        abilities: ['sales.order.read', 'sales.order.read'],
      })
    )
    expect(token).toMatch(/^atl_[A-Za-z0-9_-]{43}$/)
    expect(info).toMatchObject({
      prefix: token.slice(0, 12),
      abilities: ['sales.order.read'],
      expiresAt: '2026-08-30T10:00:00.000Z',
      createdBy: 'u-ali',
    })
    const raw = await tx.connectionForRead().all<Record<string, unknown>>('SELECT * FROM core_api_tokens')
    expect(JSON.stringify(raw)).not.toContain(token)
    expect(raw[0]!.token_hash).toBe(hashApiToken(token))
    expect(await store.verify(token)).toEqual({
      id: info.id,
      userId: 'u-ali',
      companyId: 'c1',
      abilities: ['sales.order.read'],
    })
    expect((await store.list({ userId: 'u-ali' }))[0]!.lastUsedAt).toBe('2026-06-01T10:00:00.000Z')
  })

  it('geçersiz biçim, bilinmeyen, iptal edilmiş ve süresi dolmuş token reddedilir', async () => {
    expect(await store.verify('atl_kisa')).toBeUndefined()
    expect(await store.verify(`atl_${'x'.repeat(43)}`)).toBeUndefined()
    const a = await store.issue({
      userId: 'u-ali',
      companyId: 'c1',
      name: 'A',
      abilities: ['sales.order.read'],
      expiresInDays: 1,
    })
    const b = await store.issue({ userId: 'u-ali', companyId: 'c1', name: 'B', abilities: ['sales.order.read'] })
    await store.revoke(b.info.id, 'u-ali')
    expect(await store.verify(b.token)).toBeUndefined()
    await expect(store.revoke(b.info.id)).rejects.toThrow(/bulunamadı/)
    clock.advance(86_400_000)
    expect(await store.verify(a.token)).toBeUndefined()
  })

  it('başkasının tokenı iptal edilemez; kullanıcının bütün tokenları iptal edilebilir', async () => {
    const a = await store.issue({ userId: 'u-ali', companyId: 'c1', name: 'A', abilities: ['sales.order.read'] })
    await store.issue({ userId: 'u-ali', companyId: 'c2', name: 'B', abilities: ['sales.order.read'] })
    await expect(store.revoke(a.info.id, 'u-veli')).rejects.toThrow(/bulunamadı/)
    expect(await store.revokeAllForUser('u-ali')).toBe(2)
    expect(await store.verify(a.token)).toBeUndefined()
  })

  it('ad, kapsam ve süre doğrulanır', async () => {
    await expect(
      store.issue({ userId: 'u', companyId: 'c1', name: '', abilities: ['sales.order.read'] })
    ).rejects.toThrow(/adı/)
    await expect(store.issue({ userId: 'u', companyId: 'c1', name: 'x', abilities: [] })).rejects.toThrow(/kapsam/)
    await expect(
      store.issue({ userId: 'u', companyId: 'c1', name: 'x', abilities: ['base.user.manage'] })
    ).rejects.toThrow(/Tanımsız/)
    await expect(
      store.issue({ userId: 'u', companyId: 'c1', name: 'x', abilities: ['sales.order.read'], expiresInDays: 0 })
    ).rejects.toThrow(/1-730/)
    await expect(
      store.issue({ userId: 'u', companyId: 'c1', name: 'x', abilities: ['sales.order.read'], expiresInDays: 731 })
    ).rejects.toThrow(/1-730/)
  })
})
