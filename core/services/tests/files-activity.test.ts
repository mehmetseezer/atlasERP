import { mkdtempSync, rmSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { userPrincipal } from '@atlas/kernel'
import { ExecutionContext, FixedClock, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { AuditService } from '@atlas/core-security'
import sharp from 'sharp'
import { ActivityService, FileService, LocalBlobStore, UserPhotoService, parseMentions, prepareImage, sanitizeFileName } from '../src/index.ts'

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])
let dir: string
let db: SqliteDatabaseManager
let tx: TransactionManager
let context: ExecutionContext
let blobs: LocalBlobStore
let files: FileService
let audit: AuditService
let activity: ActivityService

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-files-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  const clock = new FixedClock('2026-06-01T10:00:00.000Z')
  const ids = new UlidGenerator(clock)
  context = new ExecutionContext({ clock, ids })
  tx = new TransactionManager({ database: db, context, ids })
  blobs = new LocalBlobStore(join(dir, 'storage'))
  files = new FileService({ tx, context, ids, blobs, maxBytes: 1024 })
  audit = new AuditService({ tx, context, ids })
  activity = new ActivityService({ tx, context, ids, files, audit })
})

afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#2266aa' } })
const ali = userPrincipal('u-ali', { permissions: [] })
const as = <T>(companyId: string, fn: () => Promise<T>) => context.run({ principal: ali, companyId, correlationId: 'c' }, fn)

describe('FileService', () => {
  it('dosyayı saklar, okur ve şirket dışına göstermez', async () => {
    const f = await as('c1', () => files.store({ name: '../../etc/Fatura.PDF', data: PDF }))
    expect(f).toMatchObject({ name: 'Fatura.PDF', mime: 'application/pdf', size: 8, createdBy: 'u-ali', hidden: false })
    const read = await as('c1', () => files.read(f.id))
    expect([...read.data]).toEqual([...PDF])
    await expect(as('c2', () => files.get(f.id))).rejects.toThrow(/bulunamadı/)
  })

  it('tür, imza ve boyut denetler', async () => {
    await expect(as('c1', () => files.store({ name: 'x.exe', data: PDF }))).rejects.toThrow(/izin verilmiyor/)
    await expect(as('c1', () => files.store({ name: 'x.png', data: PDF }))).rejects.toThrow(/uyuşmuyor/)
    await expect(as('c1', () => files.store({ name: 'x.txt', data: new Uint8Array(2048) }))).rejects.toThrow(/büyük/)
    await expect(as('c1', () => files.store({ name: 'x.txt', data: new Uint8Array(0) }))).rejects.toThrow(/boş/)
  })

  it('gizlenen dosya okunamaz; yetim içerik temizlenir', async () => {
    const f = await as('c1', () => files.store({ name: 'a.txt', data: new TextEncoder().encode('merhaba') }))
    await as('c1', () => files.hide(f.id))
    await expect(as('c1', () => files.read(f.id))).rejects.toThrow(/bulunamadı/)
    expect((await as('c1', () => files.get(f.id, { includeHidden: true }))).hidden).toBe(true)
    mkdirSync(join(dir, 'storage', 'c1'), { recursive: true })
    const orphan = join(dir, 'storage', 'c1', 'orphan')
    writeFileSync(orphan, 'x')
    utimesSync(orphan, new Date('2026-05-01'), new Date('2026-05-01'))
    expect(await files.collectOrphans()).toBe(1)
    expect(await as('c1', () => files.get(f.id, { includeHidden: true }))).toBeTruthy()
  })

  it('modül yalnızca kendi yazdığı dosyayı okur ve gizler', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])
    const own = files.accessFor('product')
    const f = await as('c1', () => own.store({ name: 'kapak.png', data: png }))
    expect([...(await as('c1', () => own.read(f.id))).data]).toEqual([...png])
    const attached = await as('c1', () => files.store({ name: 'sozlesme.pdf', data: PDF }))
    await expect(as('c1', () => files.accessFor('crm').read(f.id))).rejects.toThrow(/bulunamadı/)
    await expect(as('c1', () => own.read(attached.id))).rejects.toThrow(/bulunamadı/)
    await expect(as('c1', () => files.accessFor('crm').hide(f.id))).rejects.toThrow(/bulunamadı/)
    await as('c1', () => own.hide(f.id))
    await expect(as('c1', () => own.read(f.id))).rejects.toThrow(/bulunamadı/)
  })

  it('küçük resim bir kez üretilir, modül sınırına uyar ve özgün dosya silinmedikçe temizlenmez', async () => {
    const own = new FileService({ tx, context, ids: new UlidGenerator(new FixedClock('2026-06-01T10:00:00.000Z')), blobs }).accessFor('product')
    const f = await as('c1', async () => own.store({ name: 'kapak.png', data: await picture(800, 400).png().toBuffer() }))
    const small = await as('c1', () => own.thumbnail(f.id))
    expect(small.mime).toBe('image/webp')
    expect(await sharp(small.data).metadata()).toMatchObject({ format: 'webp', width: 320, height: 160 })
    await expect(as('c1', () => files.accessFor('crm').thumbnail(f.id))).rejects.toThrow(/bulunamadı/)
    await expect(as('c2', () => own.thumbnail(f.id))).rejects.toThrow(/bulunamadı/)
    const kept = join(dir, 'storage', 'thumbs', '2026', '06', f.id)
    utimesSync(kept, new Date('2026-05-01'), new Date('2026-05-01'))
    writeFileSync(join(dir, 'storage', 'thumbs', 'yetim'), 'x')
    utimesSync(join(dir, 'storage', 'thumbs', 'yetim'), new Date('2026-05-01'), new Date('2026-05-01'))
    expect(await files.collectOrphans()).toBe(1)
    writeFileSync(kept, 'saklanan')
    expect(Buffer.from((await as('c1', () => own.thumbnail(f.id))).data).toString()).toBe('saklanan')
    const pdf = await as('c1', () => own.store({ name: 'a.pdf', data: PDF }))
    await expect(as('c1', () => own.thumbnail(pdf.id))).rejects.toThrow(/küçük resmi yok/)
  })

  it('dosya adı ve anahtar güvenliği', async () => {
    expect(sanitizeFileName('C:\\temp\\rapor<1>.csv')).toBe('rapor1.csv')
    expect(() => sanitizeFileName('...')).toThrow()
    await expect(blobs.read('../x')).rejects.toThrow(/anahtar/)
  })
})

describe('ActivityService', () => {
  it('yorum, not ve ek zaman çizelgesinde; yorum yazan takipçi olur', async () => {
    const f = await as('c1', () => files.store({ name: 'a.pdf', data: PDF }))
    await as('c1', () => activity.comment('sales.order', 'o1', 'Merhaba @ayse.k ve @mehmet.'))
    await as('c1', () => activity.note('sales.order', 'o1', 'e-Fatura iletildi'))
    await as('c1', () => activity.attach('sales.order', 'o1', f.id))
    await as('c1', () => audit.record({ action: 'sales.confirm.v1', outcome: 'success', resourceType: 'sales.order', resourceId: 'o1' }))
    await as('c1', () => audit.record({ action: 'sales.confirm.v1', outcome: 'denied', resourceType: 'sales.order', resourceId: 'o1' }))
    const items = await as('c1', () => activity.timeline('sales.order', 'o1'))
    expect(items.map((i) => (i.source === 'audit' ? `audit:${i.action}` : i.kind)).sort()).toEqual(
      ['attachment', 'audit:sales.confirm.v1', 'comment', 'note'].sort()
    )
    const comment = items.find((i) => i.source === 'activity' && i.kind === 'comment')
    expect(comment).toMatchObject({ mentions: ['ayse.k', 'mehmet'], actorId: 'u-ali' })
    expect(await as('c1', () => activity.followers('sales.order', 'o1'))).toEqual(['u-ali'])
    expect(await as('c2', () => activity.timeline('sales.order', 'o1'))).toEqual([])
  })

  it('geçmiş: değişiklik, not ve işlemi yapanın adı', async () => {
    const named = new ActivityService({ tx, context, ids: new UlidGenerator(new FixedClock('2026-06-01T10:00:00.000Z')), files, audit, resolveName: async () => 'Ali Veli' })
    await as('c1', () => named.note('sales.order', 'o1', 'iletildi'))
    await as('c1', () =>
      audit.record({ action: 'sales.confirm.v1', outcome: 'success', resourceType: 'sales.order', resourceId: 'o1', changes: { status: { before: 'a', after: 'b' } } })
    )
    const items = await as('c1', () => named.history('sales.order', 'o1'))
    expect(items.find((i) => i.kind === 'note')).toMatchObject({ body: 'iletildi', action: null, actorName: 'Ali Veli' })
    expect(items.find((i) => i.kind === 'change')).toMatchObject({
      action: 'sales.confirm.v1',
      changes: { status: { before: 'a', after: 'b' } },
      actorName: 'Ali Veli',
    })
  })

  it('ek gizlenince dosyası da gizlenir; not gizlenemez', async () => {
    const f = await as('c1', () => files.store({ name: 'a.pdf', data: PDF }))
    const a = await as('c1', () => activity.attach('sales.order', 'o1', f.id))
    const n = await as('c1', () => activity.note('sales.order', 'o1', 'sistem'))
    await as('c1', () => activity.hide(a.id))
    await expect(as('c1', () => files.get(f.id))).rejects.toThrow(/bulunamadı/)
    await expect(as('c1', () => activity.hide(n.id))).rejects.toThrow(/gizlenemez/)
    expect((await as('c1', () => activity.timeline('sales.order', 'o1'))).map((i) => i.id)).toEqual([n.id])
  })

  it('takip bırakılır; geçersiz girdiler reddedilir', async () => {
    await as('c1', () => activity.follow('sales.order', 'o1', 'u-x'))
    await as('c1', () => activity.follow('sales.order', 'o1', 'u-x'))
    await as('c1', () => activity.unfollow('sales.order', 'o1', 'u-x'))
    expect(await as('c1', () => activity.followers('sales.order', 'o1'))).toEqual([])
    await expect(as('c1', () => activity.comment('Sales Order', 'o1', 'x'))).rejects.toThrow(/kaynak türü/)
    await expect(as('c1', () => activity.comment('sales.order', 'o1', '   '))).rejects.toThrow(/boş/)
  })

  it('bahsetmeleri ayrıştırır', () => {
    expect(parseMentions('selam @ali, @ali ve mail@site.com @veli.')).toEqual(['ali', 'veli'])
  })
})

describe('resimler', () => {
  it('yönü düzeltilir, küçültülür ve üst verileri atılır', async () => {
    const photo = await picture(3000, 1000).withExif({ IFD0: { Copyright: 'Konum: Ankara' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer()
    const saved = await prepareImage({ name: 'Raf.JPEG', data: photo })
    expect(saved.name).toBe('Raf.jpg')
    const meta = await sharp(saved.data).metadata()
    expect([meta.format, meta.width, meta.height, meta.orientation, meta.exif]).toEqual(['jpeg', 683, 2048, undefined, undefined])
    expect((await prepareImage({ name: 'a.gif', data: await picture(10, 10).gif().toBuffer() })).name).toBe('a.png')
  })

  it('baskı resmi PDF’in kabul ettiği türe çevrilir ve daha küçük saklanır', async () => {
    const saved = await prepareImage({ name: 'logo.webp', data: await picture(3000, 600).webp().toBuffer() }, { print: true })
    const meta = await sharp(saved.data).metadata()
    expect([saved.name, meta.format, meta.width, meta.height]).toEqual(['logo.png', 'png', 1000, 200])
  })

  it('resim olmayan ya da bozuk dosya reddedilir', async () => {
    await expect(prepareImage({ name: 'a.pdf', data: PDF })).rejects.toThrow(/PNG, JPG/)
    await expect(prepareImage({ name: 'a.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]) })).rejects.toThrow(/açılamadı/)
  })

  it('profil resmi şirkete bağlı değildir, kare kesilir; değişince eskisi gizlenir', async () => {
    const all = new FileService({ tx, context, ids: new UlidGenerator(new FixedClock('2026-06-01T10:00:00.000Z')), blobs })
    const photos = new UserPhotoService({ tx, context, files: all.platformAccess('account') })
    const image = async (w: number, h: number) => ({ name: 'ben.png', data: await picture(w, h).png().toBuffer() })
    const user = userPrincipal('u-ali', { permissions: [] })
    const me = <T>(fn: () => Promise<T>) => context.run({ principal: user, correlationId: 'c' }, fn)
    await me(async () => photos.save(await image(900, 300)))
    const first = (await photos.fileOf('u-ali'))!
    const shown = await sharp((await photos.read('u-ali')).data).metadata()
    expect([shown.width, shown.height]).toEqual([320, 320])
    await expect(as('c1', () => all.read(first))).rejects.toThrow(/bulunamadı/)
    await me(async () => photos.save(await image(300, 300)))
    expect(await photos.fileOf('u-ali')).not.toBe(first)
    await expect(all.platformAccess('account').read(first)).rejects.toThrow(/bulunamadı/)
    await me(() => photos.remove())
    await expect(photos.read('u-ali')).rejects.toThrow(/bulunamadı/)
  })
})
