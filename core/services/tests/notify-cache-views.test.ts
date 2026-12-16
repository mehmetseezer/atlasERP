import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SYSTEM_PRINCIPAL, userPrincipal } from '@atlas/kernel'
import { ExecutionContext, FixedClock, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { ActivityService, CacheService, FileService, LocalBlobStore, NotificationService, SavedViewService } from '../src/index.ts'

let dir: string
let db: SqliteDatabaseManager
let context: ExecutionContext
let clock: FixedClock
let ids: UlidGenerator
let tx: TransactionManager
let notifications: NotificationService

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-notify-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  clock = new FixedClock('2026-06-01T10:00:00.000Z')
  ids = new UlidGenerator(clock)
  context = new ExecutionContext({ clock, ids })
  tx = new TransactionManager({ database: db, context, ids })
  notifications = new NotificationService({ tx, context, ids })
})

afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const user = (id: string) => userPrincipal(id, { permissions: [] })
const as = <T>(userId: string, companyId: string, fn: () => Promise<T>) => context.run({ principal: user(userId), companyId }, fn)

describe('NotificationService', () => {
  it('işlemi yapanı atlar, tercihe uyar, zorunluyu her zaman iletir; commit sonrası dinleyiciye düşer', async () => {
    const live: string[] = []
    notifications.onDelivered((n) => live.push(`${n.userId}:${n.kind}`))
    await notifications.setPreference('u-b', 'sales.order-confirmed', 'in_app', false)
    const n = await as('u-a', 'c1', () =>
      notifications.notify(['u-a', 'u-b', 'u-c', 'u-c'], { kind: 'sales.order-confirmed', title: 'Sipariş onaylandı', link: '/sales/orders/1' })
    )
    expect(n).toBe(1)
    expect(await as('u-b', 'c1', () => notifications.notify(['u-b'], { kind: 'sales.order-confirmed', title: 'Onay bekliyor', mandatory: true }))).toBe(0)
    await as('u-a', 'c1', () => notifications.notify(['u-b'], { kind: 'sales.order-confirmed', title: 'Onay bekliyor', mandatory: true }))
    expect(live).toEqual(['u-c:sales.order-confirmed', 'u-b:sales.order-confirmed'])
    expect(await as('u-c', 'c1', () => notifications.unreadCount('u-c'))).toBe(1)
    expect(await as('u-c', 'c2', () => notifications.unreadCount('u-c'))).toBe(0)
  })

  it('transaction geri alınırsa bildirim yazılmaz ve iletilmez', async () => {
    const live: string[] = []
    notifications.onDelivered((n) => live.push(n.userId))
    await expect(
      as('u-a', 'c1', () =>
        tx.transaction(async () => {
          await notifications.notify(['u-b'], { kind: 'sales.x', title: 'x' })
          throw new Error('iptal')
        })
      )
    ).rejects.toThrow('iptal')
    expect(live).toEqual([])
    expect(await as('u-b', 'c1', () => notifications.list('u-b'))).toEqual([])
  })

  it('okundu işaretleme, sistem adına çalışan iş, doğrulama ve modül öneki', async () => {
    await context.run({ principal: { ...SYSTEM_PRINCIPAL, onBehalfOf: 'u-a' }, companyId: 'c1' }, () =>
      notifications.notify(['u-a', 'u-b'], { kind: 'sales.x', title: 'Gece işi bitti' })
    )
    const [item] = await as('u-b', 'c1', () => notifications.list('u-b', { unreadOnly: true }))
    expect(item).toMatchObject({ title: 'Gece işi bitti', actorId: 'u-a' })
    expect(await as('u-b', 'c1', () => notifications.markRead('u-b'))).toBe(1)
    expect(await as('u-b', 'c1', () => notifications.unreadCount('u-b'))).toBe(0)
    await expect(as('u-a', 'c1', () => notifications.notify(['u-b'], { kind: 'sales.x', title: 'x', link: 'https://evil' }))).rejects.toThrow(/uygulama içi/)
    await expect(as('u-a', 'c1', () => notifications.accessFor('stock').notify(['u-b'], { kind: 'sales.x', title: 'x' }))).rejects.toThrow(/kendi bildirim/)
  })

  it('yorum takipçilere ve bahsedilenlere bildirim üretir', async () => {
    const files = new FileService({ tx, context, ids, blobs: new LocalBlobStore(join(dir, 's')) })
    const activity = new ActivityService({ tx, context, ids, files, notifications, resolveMention: async (h) => (h === 'veli' ? 'u-veli' : undefined) })
    await as('u-a', 'c1', () => activity.follow('sales.order', 'o1', 'u-takip'))
    await as('u-a', 'c1', () => activity.comment('sales.order', 'o1', 'Kontrol eder misin @veli @bilinmeyen'))
    expect((await as('u-veli', 'c1', () => notifications.list('u-veli')))[0]).toMatchObject({ kind: 'core.mention', resourceId: 'o1' })
    expect((await as('u-takip', 'c1', () => notifications.list('u-takip')))[0]).toMatchObject({ kind: 'core.comment' })
    expect(await as('u-a', 'c1', () => notifications.unreadCount('u-a'))).toBe(0)
  })
})

describe('CacheService', () => {
  it('modül ve şirket kapsamlı, süreli, LRU ve eşzamanlı yükleme birleşir', async () => {
    const cache = new CacheService({ context, maxEntries: 2 })
    const sales = cache.accessFor('sales')
    await context.run({ companyId: 'c1' }, async () => sales.set('k', 1, 1000))
    expect(await context.run({ companyId: 'c2' }, async () => sales.get('k'))).toBeUndefined()
    expect(await context.run({ companyId: 'c1' }, async () => cache.accessFor('stock').get('k'))).toBeUndefined()
    expect(await context.run({ companyId: 'c1' }, async () => sales.get('k'))).toBe(1)
    clock.advance(1000)
    expect(await context.run({ companyId: 'c1' }, async () => sales.get('k'))).toBeUndefined()
    let loads = 0
    const load = async () => (++loads, 'v')
    const [a, b] = await context.run({ companyId: 'c1' }, () => Promise.all([sales.getOrSet('x', 1000, load), sales.getOrSet('x', 1000, load)]))
    expect([a, b, loads]).toEqual(['v', 'v', 1])
    await context.run({ companyId: 'c1' }, async () => {
      sales.set('y', 2, 1000)
      sales.get('x')
      sales.set('z', 3, 1000)
    })
    expect(await context.run({ companyId: 'c1' }, async () => [sales.get('x'), sales.get('y'), sales.get('z')])).toEqual(['v', undefined, 3])
    cache.clear('sales', 'c1')
    expect(cache.size).toBe(0)
  })
})

describe('SavedViewService', () => {
  it('kendi ve paylaşılan görünümler, tek varsayılan, yalnızca sahibi değiştirir', async () => {
    const views = new SavedViewService({ tx, context, ids })
    const mine = await as('u-a', 'c1', () => views.save({ listKey: 'sales.orders', name: 'Açık siparişlerim', state: { qf: 'status', q: 'open' }, isDefault: true }))
    await as('u-a', 'c1', () => views.save({ listKey: 'sales.orders', name: 'Bu ay', state: {}, isDefault: true, shared: true }))
    await as('u-b', 'c1', () => views.save({ listKey: 'sales.orders', name: 'Özel', state: {} }))
    expect((await as('u-a', 'c1', () => views.defaultFor('sales.orders')))?.name).toBe('Bu ay')
    expect((await as('u-b', 'c1', () => views.list('sales.orders'))).map((v) => v.name)).toEqual(['Özel', 'Bu ay'])
    expect(await as('u-b', 'c2', () => views.list('sales.orders'))).toEqual([])
    await expect(as('u-b', 'c1', () => views.save({ id: mine.id, listKey: 'sales.orders', name: 'x', state: {} }))).rejects.toThrow(/kendi/)
    await expect(as('u-b', 'c1', () => views.remove(mine.id))).rejects.toThrow(/size ait değil/)
    await as('u-a', 'c1', () => views.remove(mine.id))
    expect((await as('u-a', 'c1', () => views.list('sales.orders'))).map((v) => v.name)).toEqual(['Bu ay'])
  })
})
