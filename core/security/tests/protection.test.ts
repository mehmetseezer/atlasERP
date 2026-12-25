import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ExecutionContext, FixedClock, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { AuditService, FieldCipher, SecretStore, generateFieldKey, parseFieldKeys, protectionFor } from '../src/index.ts'

describe('FieldCipher', () => {
  const [k1, k2] = [generateFieldKey('k1'), generateFieldKey('k2')]

  it('şifreler, bağlama bağlar ve değişikliği yakalar', () => {
    const c = new FieldCipher(parseFieldKeys(k1))
    const enc = c.encrypt('TR33 0006 1005 1978 6457 8413 26', 'contacts.bank.iban:b1')
    expect(enc).toMatch(/^enc1:k1:/)
    expect(c.encrypt('x', 'a')).not.toBe(c.encrypt('x', 'a'))
    expect(c.decrypt(enc, 'contacts.bank.iban:b1')).toBe('TR33 0006 1005 1978 6457 8413 26')
    expect(() => c.decrypt(enc, 'contacts.bank.iban:b2')).toThrow(/çözülemedi/)
    const parts = enc.split(':')
    parts[3] = Buffer.from('bozuk-değer-uzunca-bir-metin').toString('base64url')
    expect(() => c.decrypt(parts.join(':'), 'contacts.bank.iban:b1')).toThrow(/çözülemedi/)
    expect(() => c.decrypt('düz metin', 'x')).toThrow(/biçimi/)
  })

  it('anahtar rotasyonu: eski değer yeni anahtar listesiyle çözülür, yeniden şifreleme gerekir', () => {
    const old = new FieldCipher(parseFieldKeys(k1))
    const enc = old.encrypt('gizli', 'ctx')
    const rotated = new FieldCipher(parseFieldKeys(`${k2},${k1}`))
    expect(rotated.decrypt(enc, 'ctx')).toBe('gizli')
    expect(rotated.needsRotation(enc)).toBe(true)
    expect(rotated.needsRotation(rotated.encrypt('gizli', 'ctx'))).toBe(false)
    expect(() => new FieldCipher(parseFieldKeys(k2)).decrypt(enc, 'ctx')).toThrow(/anahtarı yok/)
  })

  it('kör indeks deterministik ve bağlama özel; APP_KEY yedeği; hatalı anahtarlar', () => {
    const c = new FieldCipher(parseFieldKeys(undefined, 'base64:çok-gizli-uygulama-anahtarı'))
    expect(c.activeKeyId).toBe('app')
    expect(c.blindIndex('12345678901', 'tckn')).toBe(c.blindIndex('12345678901', 'tckn'))
    expect(c.blindIndex('12345678901', 'tckn')).not.toBe(c.blindIndex('12345678901', 'vkn'))
    // Sonradan ayrı anahtar verilince uygulama anahtarıyla yazılanlar okunmaya devam eder.
    const later = new FieldCipher(parseFieldKeys(k1, 'base64:çok-gizli-uygulama-anahtarı'))
    expect(later.activeKeyId).toBe('k1')
    expect(later.decrypt(c.encrypt('gizli', 'x'), 'x')).toBe('gizli')
    expect(() => parseFieldKeys('k1:YWJj')).toThrow(/32 bayt/)
    expect(() => new FieldCipher([]).encrypt('x', 'y')).toThrow(/yapılandırılmamış/)
  })
})

describe('SecretStore', () => {
  let dir: string
  let db: SqliteDatabaseManager
  let context: ExecutionContext
  let tx: TransactionManager
  let audit: AuditService
  let cipher: FieldCipher
  let secrets: SecretStore
  let k1: string

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-secrets-'))
    db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
    await db.open()
    await ensureCoreSchema(db, () => new Date())
    const clock = new FixedClock('2026-06-01T10:00:00.000Z')
    const ids = new UlidGenerator(clock)
    context = new ExecutionContext({ clock, ids })
    tx = new TransactionManager({ database: db, context, ids })
    audit = new AuditService({ tx, context, ids })
    k1 = generateFieldKey('k1')
    cipher = new FieldCipher(parseFieldKeys(k1))
    secrets = new SecretStore({ tx, context, cipher, audit })
  })

  afterEach(async () => {
    await db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const inCompany = <T>(companyId: string, fn: () => Promise<T>) => context.run({ companyId }, fn)

  it('şirket sırrı platform sırrının önüne geçer; değer şifreli saklanır; audit yalnızca adı yazar', async () => {
    await context.run({}, () => secrets.set('edocument.api-key', 'genel', ''))
    await inCompany('c1', () => secrets.set('edocument.api-key', 'c1-anahtar'))
    expect(await inCompany('c1', () => secrets.get('edocument.api-key'))).toBe('c1-anahtar')
    expect(await inCompany('c2', () => secrets.get('edocument.api-key'))).toBe('genel')
    expect(await inCompany('c2', () => secrets.get('edocument.other'))).toBeUndefined()
    const raw = await db.reader().all<{ value: string }>('SELECT value FROM core_secrets')
    expect(raw.every((r) => r.value.startsWith('enc1:') && !r.value.includes('anahtar'))).toBe(true)
    const log = await audit.history({ resourceType: 'core.secret' })
    expect(log.map((l) => l.resourceId)).toEqual(['c1:edocument.api-key', ':edocument.api-key'])
    expect(JSON.stringify(log)).not.toContain('c1-anahtar')
    expect((await secrets.list()).map((s) => [s.companyId, s.name])).toEqual([
      ['', 'edocument.api-key'],
      ['c1', 'edocument.api-key'],
    ])
  })

  it('rotasyon eski anahtarla şifrelenmiş sırları yeniden şifreler', async () => {
    await inCompany('c1', () => secrets.set('mail.smtp-password', 'p4ss'))
    const store2 = new SecretStore({ tx, context, cipher: new FieldCipher(parseFieldKeys(`${generateFieldKey('k2')},${k1}`)) })
    expect(await store2.rotate()).toBe(1)
    expect(await store2.rotate()).toBe(0)
    expect(await inCompany('c1', () => store2.get('mail.smtp-password'))).toBe('p4ss')
  })

  it('modül yalnızca kendi sırlarını okur; alan bağlamı modül önekli', async () => {
    await inCompany('c1', () => secrets.set('edocument.api-key', 'x'))
    const p = protectionFor('mail', secrets, cipher)
    await expect(inCompany('c1', () => p.secrets.get('edocument.api-key'))).rejects.toThrow(/kendi sırlarını/)
    await expect(inCompany('c1', () => p.secrets.set('edocument.api-key', 'x'))).rejects.toThrow(/kendi sırlarını/)
    const enc = p.crypto.encrypt('12345678901', 'hr.employee.tckn:e1')
    expect(protectionFor('mail', secrets, cipher).crypto.decrypt(enc, 'hr.employee.tckn:e1')).toBe('12345678901')
    expect(() => protectionFor('hr', secrets, cipher).crypto.decrypt(enc, 'hr.employee.tckn:e1')).toThrow(/çözülemedi/)
    await expect(inCompany('c1', () => secrets.set('kötü ad', 'x'))).rejects.toThrow(/biçiminde/)
  })
})
