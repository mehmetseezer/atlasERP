import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ExecutionContext, FixedClock, Logger, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { AuditService, CredentialStore, SESSION_USER_KEY, SqliteSessionStore } from '@atlas/core-security'
import { JobQueue, MemoryMailTransport, PasswordService, type MailTransport } from '../src/index.ts'

const OLD = 'Eski-Anahtar-2026'
const NEW = 'Yeni-Anahtar-2026'
const MINUTE = 60_000

let dir: string
let clock: FixedClock
let db: SqliteDatabaseManager
let queue: JobQueue
let credentials: CredentialStore
let sessions: SqliteSessionStore
let mail: MemoryMailTransport
let passwords: PasswordService
let active: boolean
let build: (transport: MailTransport | undefined) => PasswordService

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-passwords-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  clock = new FixedClock('2026-06-01T10:00:00.000Z')
  const ids = new UlidGenerator(clock)
  const context = new ExecutionContext({ clock, ids })
  const tx = new TransactionManager({ database: db, context, ids })
  credentials = new CredentialStore({ tx, clock, cost: { memory: 64, passes: 1, parallelism: 1 } })
  sessions = new SqliteSessionStore({ tx, clock, idleTimeoutMs: 1e7, absoluteTimeoutMs: 1e7 })
  mail = new MemoryMailTransport()
  active = true
  build = (transport) => {
    queue = new JobQueue({ tx, context, ids })
    return new PasswordService({
      tx,
      context,
      queue,
      credentials,
      sessions,
      audit: new AuditService({ tx, context, ids }),
      logger: new Logger({ level: 'fatal', context, sink: () => {} }),
      user: async (id) => (id === 'ayse' ? { email: 'ayse@acme.test', name: 'Ayşe', isActive: active } : undefined),
      ...(transport ? { transport } : {}),
      appUrl: 'https://erp.acme.test',
    })
  }
  passwords = build(mail)
  await credentials.setPassword('ayse', OLD, { mustChange: true })
  await sessions.write('s1', { [SESSION_USER_KEY]: 'ayse' })
})

afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const link = () => /https:\/\/erp\.acme\.test\/password\/reset\/(\S+)/.exec(mail.sent.at(-1)!.text)![1]!
const audits = async () => (await db.reader().all<{ action: string }>('SELECT action FROM core_audit_log')).map((r) => r.action)

describe('parola değiştirme ve sıfırlama (ADR-0057)', () => {
  it('değişen parola zorunluluğu kaldırır, oturumları kapatır ve denetime yazılır', async () => {
    await expect(passwords.change('ayse', OLD, OLD)).rejects.toMatchObject({ issues: [{ message: 'mevcut paroladan farklı olmalı' }] })
    await expect(passwords.change('ayse', OLD, 'kısa')).rejects.toThrow(/kurala/)
    expect(await sessions.read('s1')).not.toBeNull()
    await passwords.change('ayse', OLD, NEW)
    expect(await credentials.verify('ayse', OLD)).toBeUndefined()
    expect(await credentials.verify('ayse', NEW)).toEqual({ mustChange: false })
    expect(await sessions.read('s1')).toBeNull()
    expect(await audits()).toEqual(['auth.password-change'])
  })

  it('bağlantı bir kez kullanılır; açık hâli veritabanında durmaz', async () => {
    expect(await passwords.sendResetLink('ayse')).toBe('sent')
    const token = link()
    const stored = await db.reader().all<{ token_hash: string }>('SELECT token_hash FROM core_password_resets')
    expect(stored).toHaveLength(1)
    expect(stored[0]!.token_hash).not.toContain(token)
    await expect(passwords.reset(token, 'kısa')).rejects.toThrow(/kurala/)
    expect(await passwords.reset(token, NEW)).toBe(true)
    expect(await credentials.verify('ayse', NEW)).toEqual({ mustChange: false })
    expect(await sessions.read('s1')).toBeNull()
    expect(await passwords.reset(token, OLD)).toBe(false)
    expect(await audits()).toEqual(['auth.password-reset'])
  })

  it('süresi dolan, yenisi istenen ya da pasif kullanıcıya ait bağlantı çalışmaz', async () => {
    await passwords.sendResetLink('ayse')
    const first = link()
    expect(await passwords.sendResetLink('ayse')).toBe('skipped')
    clock.advance(3 * MINUTE)
    await passwords.sendResetLink('ayse')
    const second = link()
    expect(await passwords.resetUser(first)).toBeUndefined()
    expect(await passwords.resetUser(second)).toBe('ayse')
    active = false
    expect(await passwords.reset(second, NEW)).toBe(false)
    expect(await passwords.sendResetLink('ayse')).toBe('skipped')
    active = true
    clock.advance(61 * MINUTE)
    expect(await passwords.reset(second, NEW)).toBe(false)
    expect(await passwords.reset("' OR 1=1", NEW)).toBe(false)
  })

  it('gönderim hatası yeniden denenebilir', async () => {
    passwords = build({ name: 'smtp', send: () => Promise.reject(new Error('bağlantı yok')) })
    await expect(passwords.sendResetLink('ayse')).rejects.toThrow('bağlantı yok')
    passwords = build(mail)
    expect(await passwords.sendResetLink('ayse')).toBe('sent')
  })

  it('istek, hesap olsun olmasın aynı işi bırakır ve bağlantıyı kuyruğa yazmaz', async () => {
    await passwords.requestReset('ayse')
    await passwords.requestReset('ayse')
    await passwords.requestReset(undefined)
    const jobs = await db.reader().all<{ payload: string }>('SELECT payload FROM core_jobs ORDER BY id')
    expect(jobs.map((j) => JSON.parse(j.payload))).toEqual([{ userId: 'ayse' }, { userId: null }])
    expect(build(undefined).canReset).toBe(false)
  })
})
