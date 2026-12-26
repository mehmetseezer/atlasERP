import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { userPrincipal, ValidationError } from '@atlas/kernel'
import { ExecutionContext, FixedClock, UlidGenerator, type Logger } from '@atlas/core-kernel'
import { ensureCoreSchema, SqliteDatabaseManager, TransactionManager } from '@atlas/core-data'
import { CorrespondenceService, FileService, JobQueue, LocalBlobStore, MemoryMailTransport, type MailTransport } from '../src/index.ts'

const TYPE = 'crm.lead'
const LETTER = { recipient: 'musteri@ornek.test', subject: 'Teklif', body: 'Merhaba,\nteklifimiz ektedir.' }
const silent = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger
const ali = userPrincipal('u-ali', { permissions: [] })

let dir: string
let db: SqliteDatabaseManager
let context: ExecutionContext
let mail: MemoryMailTransport

function service(transport?: MailTransport) {
  const ids = new UlidGenerator(new FixedClock('2026-06-01T10:00:00.000Z'))
  const tx = new TransactionManager({ database: db, context, ids })
  return new CorrespondenceService({
    tx,
    context,
    ids,
    queue: new JobQueue({ tx, context, ids }),
    files: new FileService({ tx, context, ids, blobs: new LocalBlobStore(join(dir, 'files')) }),
    logger: silent,
    author: (id) => Promise.resolve(id === 'u-ali' ? { name: 'Ali Veli', email: 'ali@acme.test' } : undefined),
    appUrl: 'https://erp.acme.test',
    ...(transport ? { transport } : {}),
  })
}
const as = <T>(companyId: string, fn: () => Promise<T>) => context.run({ principal: ali, companyId, correlationId: 'c' }, fn)
const jobs = async () => (await db.reader().all<{ payload: string }>("SELECT payload FROM core_jobs WHERE name = 'core.send-correspondence'")).length

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-messages-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  const clock = new FixedClock('2026-06-01T10:00:00.000Z')
  context = new ExecutionContext({ clock, ids: new UlidGenerator(clock) })
  mail = new MemoryMailTransport()
})
afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('kayda bağlı yazışma', () => {
  it('eki saklar, iletiyle gönderir ve yalnızca kendi kaydından okutur', async () => {
    const s = service(mail)
    const data = Buffer.from('%PDF-1.7 teklif')
    const id = await as('c1', () => s.write(TYPE, 'l1', LETTER, [{ name: 'TK-1.pdf', data }]))
    const [message] = await as('c1', () => s.list(TYPE, 'l1'))
    expect(message!.attachments).toMatchObject([{ name: 'TK-1.pdf', size: data.length }])
    const fileId = message!.attachments[0]!.id
    expect((await as('c1', () => s.attachment(TYPE, 'l1', id, fileId))).data.equals(data)).toBe(true)
    await expect(as('c1', () => s.attachment(TYPE, 'l2', id, fileId))).rejects.toThrow('Ek bulunamadı')
    await expect(as('c2', () => s.attachment(TYPE, 'l1', id, fileId))).rejects.toThrow('Ek bulunamadı')
    await as('c1', () => s.deliver(id))
    expect(mail.sent[0]!.attachments).toMatchObject([{ name: 'TK-1.pdf', mime: 'application/pdf' }])
    await expect(as('c1', () => s.write(TYPE, 'l1', LETTER, [{ name: 'a.exe', data }]))).rejects.toThrow('izin verilmiyor')
    expect(await as('c1', () => s.list(TYPE, 'l1'))).toHaveLength(1)
  })

  it('iletiyi kuyruğa alır, yazanın adıyla ve yanıt adresiyle bir kez gönderir', async () => {
    const s = service(mail)
    const id = await as('c1', () => s.write(TYPE, 'l1', LETTER))
    expect(await jobs()).toBe(1)
    expect(mail.sent).toHaveLength(0)
    expect((await as('c1', () => s.list(TYPE, 'l1')))[0]).toMatchObject({ status: 'queued', authorName: 'Ali Veli', recipient: LETTER.recipient })

    await as('c1', () => s.deliver(id))
    await as('c1', () => s.deliver(id))
    expect(mail.sent).toEqual([
      { to: LETTER.recipient, subject: 'Teklif', text: LETTER.body, messageId: `<${id.toLowerCase()}@erp.acme.test>`, fromName: 'Ali Veli', replyTo: 'ali@acme.test' },
    ])
    expect((await as('c1', () => s.list(TYPE, 'l1')))[0]).toMatchObject({ status: 'sent', sentAt: '2026-06-01T10:00:00.000Z', error: null })
  })

  it('başka kaydın ya da şirketin iletisini göstermez, göndermez', async () => {
    const s = service(mail)
    const id = await as('c1', () => s.write(TYPE, 'l1', LETTER))
    expect(await as('c1', () => s.list(TYPE, 'l2'))).toEqual([])
    expect(await as('c2', () => s.list(TYPE, 'l1'))).toEqual([])
    await as('c2', () => s.deliver(id))
    expect(mail.sent).toHaveLength(0)
    await expect(as('c1', () => s.resend(TYPE, 'l2', id))).rejects.toThrow(/bulunamadı/)
  })

  it('hata ancak son denemede iletiye yazılır; gönderilemeyen ileti bir kez yeniden kuyruğa alınır', async () => {
    const s = service({ name: 'bozuk', send: () => Promise.reject(new Error('550 alıcı yok')) })
    const id = await as('c1', () => s.write(TYPE, 'l1', LETTER))
    const status = async () => (await as('c1', () => s.list(TYPE, 'l1')))[0]
    await expect(as('c1', () => s.deliver(id, 1))).rejects.toThrow('550')
    expect(await status()).toMatchObject({ status: 'queued', error: null })
    await expect(as('c1', () => s.resend(TYPE, 'l1', id))).rejects.toThrow(/gönderilemeyen/)
    await expect(as('c1', () => s.deliver(id, 5))).rejects.toThrow('550')
    expect(await status()).toMatchObject({ status: 'failed', error: '550 alıcı yok' })
    await as('c1', () => s.resend(TYPE, 'l1', id))
    expect(await status()).toMatchObject({ status: 'queued', error: null })
    expect(await jobs()).toBe(2)
    await expect(as('c1', () => s.resend(TYPE, 'l1', id))).rejects.toThrow(/gönderilemeyen/)
  })

  it('geçersiz adresi, başlığa satır eklemeyi ve boş iletiyi reddeder; e-posta kapalıyken yazılmaz', async () => {
    const s = service(mail)
    const paths = async (over: object) => {
      const error = await as('c1', () => s.write(TYPE, 'l1', { ...LETTER, ...over })).catch((e: unknown) => e)
      return (error as ValidationError).issues.map((x) => x.path)
    }
    expect(await paths({ recipient: 'a@b.test, c@d.test' })).toEqual(['recipient'])
    expect(await paths({ subject: 'Teklif\r\nBcc: x@y.test' })).toEqual(['subject'])
    expect(await paths({ body: '  ' })).toEqual(['body'])
    expect(service().canSend).toBe(false)
    await expect(as('c1', () => service().write(TYPE, 'l1', LETTER))).rejects.toThrow(/kapalı/)
    expect(await jobs()).toBe(0)
  })
})
