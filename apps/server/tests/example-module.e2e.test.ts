/**
 * Uçtan uca doğrulama (PDF 12.1 Aşama 2-3 çıkış ölçütleri):
 * - Uygulama açılır ve kapanır; context ve transaction bir istek boyunca taşınır.
 * - Örnek modül manifest üzerinden keşfedilir, kurulur, etkinleştirilir,
 *   kendi namespace'iyle kayıt olur ve command/query hattı UoW + outbox ile çalışır.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AuthenticationError,
  AuthorizationError,
  DomainError,
  MissingCompanyContextError,
  ValidationError,
  userPrincipal,
  type Principal,
} from '@atlas/kernel'
import { InMemoryMembershipStore, SecurityTokens } from '@atlas/core-security'
import { CreateNote, ListNotes } from '@atlas/addon-example/contracts'
import { MessagingTokens } from '@atlas/core-messaging'
import { DataTokens } from '@atlas/core-data'
import { assertModuleContracts, checkTenantIsolation } from '@atlas/testing'
import { RuntimeTokens } from '@atlas/core-runtime'
import { createApplication, type Application } from '../start/kernel.ts'

const editor: Principal = userPrincipal('u-editor', { permissions: ['example.note.create', 'example.note.read'] })
const reader: Principal = userPrincipal('u-reader', { permissions: ['example.note.read'] })

describe('Example modülü uçtan uca', () => {
  let dir: string
  let apps: Application[]
  const memberships = new InMemoryMembershipStore().grant('u-editor', 'co-A', 'co-B').grant('u-reader', 'co-A')

  const boot = async (profile: 'console' | 'worker' | 'http' = 'console', env: Record<string, string> = {}) => {
    const app = createApplication({
      profile,
      env: { ATLAS_DB_FILE: join(dir, 'atlas.db'), LOG_LEVEL: 'fatal', NODE_ENV: 'test', ...env },
      memberships,
    })
    apps.push(app)
    await app.kernel.boot()
    return app
  }

  const as = <T>(app: Application, principal: Principal, companyId: string, fn: () => Promise<T>) =>
    app.container.resolve(SecurityTokens.CompanyContext).runAs({ principal, companyId }, fn)

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-e2e-'))
    apps = []
  })
  afterEach(async () => {
    for (const app of apps) await app.kernel.shutdown()
    rmSync(dir, { recursive: true, force: true })
  })

  it('keşif → kurulum → etkinleştirme → yeniden başlatma → READY → command/query → kontrollü kapanış', async () => {
    // İlk açılış: modül keşfedilir ve doğrulanır ama kurulu olmadığı için runtime'a alınmaz
    const first = await boot()
    expect(first.kernel.state).toBe('READY')
    expect(first.modules().status()).toEqual([
      { id: 'accounting', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'assets', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'base', version: '1.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'contacts', version: '1.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'crm', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'edocument', version: '0.3.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'example', version: '1.0.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'finance', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'fleet', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'helpdesk', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'hr', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'logistics', version: '0.2.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'maintenance', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'manufacturing', version: '0.2.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'payroll', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'pos', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'product', version: '1.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'project', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'purchase', version: '0.9.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'quality', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'sales', version: '1.2.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'stock', version: '0.10.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
    ])
    expect(await first.database().health()).toMatchObject({ ok: true, journalMode: 'wal', foreignKeys: true })

    // install: migration'lar çalışır; enable: kalıcı durum değişir, etki restart ile
    expect(await first.modules().install('example')).toEqual([
      '0001_create_example_notes.sql',
      '0002_add_example_notes_version.ts',
    ])
    await first.modules().enable('example')
    await first.kernel.shutdown()
    expect(first.kernel.state).toBe('STOPPED')

    // Kontrollü restart sonrası modül READY ve kendi namespace'iyle kayıtlı
    const app = await boot()
    expect(app.modules().status()).toEqual([
      { id: 'accounting', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'assets', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'base', version: '1.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'contacts', version: '1.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'crm', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'edocument', version: '0.3.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'example', version: '1.0.0', state: 'READY', installState: 'ENABLED' },
      { id: 'finance', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'fleet', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'helpdesk', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'hr', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'logistics', version: '0.2.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'maintenance', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'manufacturing', version: '0.2.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'payroll', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'pos', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'product', version: '1.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'project', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'purchase', version: '0.9.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'quality', version: '0.1.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'sales', version: '1.2.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
      { id: 'stock', version: '0.10.0', state: 'VALIDATED', installState: 'NOT_INSTALLED' },
    ])
    expect(app.modules().health()).toBe('ok')
    expect(
      app
        .bus()
        .handlers()
        .map((h) => `${h.kind}:${h.name}:${h.owner}`)
        .sort()
    ).toEqual(['command:example.create-note.v1:example', 'query:example.list-notes.v1:example'])

    // Command: tek UoW içinde satır + outbox olayı, bağlam bilgisiyle
    const note = await as(app, editor, 'co-A', () =>
      app.bus().dispatch(CreateNote, { title: '  İlk not ', body: 'merhaba' })
    )
    expect(note).toMatchObject({ title: 'İlk not', body: 'merhaba' })
    const outbox = await app.database().reader().all<Record<string, unknown>>('SELECT * FROM core_outbox')
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ event_name: 'example.note-created.v1', company_id: 'co-A', actor_id: 'u-editor' })
    expect(JSON.parse(outbox[0]!.payload as string)).toEqual({ noteId: note.id, title: 'İlk not' })

    // PDF 7.6: kurulu modüllerin company kapsamlı tüm tablolarında otomatik tenancy testi
    const tables = app
      .modules()
      .registry.all()
      .filter((r) => r.state === 'READY')
      .flatMap((r) => r.manifest?.data.tables ?? [])
    expect(
      await checkTenantIsolation({ tx: app.container.resolve(DataTokens.Transactions), context: app.context, tables })
    ).toEqual({
      checked: ['example_notes'],
      leaks: [],
    })

    // Sözleşme testi: handler/route izinleri ve olaylar manifestle tutarlı
    const events = app.container.resolve(MessagingTokens.Events)
    const contract = assertModuleContracts({
      manifest: app.modules().registry.get('example')!.manifest!,
      handlers: app.bus().handlers(),
      publishers: events.publishers(),
      subscribers: events.subscribers(),
      routes: app.container.resolve(RuntimeTokens.Presentation).routes(),
    })
    expect(contract.errors).toEqual([])

    // Query + şirket izolasyonu
    expect(await as(app, reader, 'co-A', () => app.bus().ask(ListNotes, {}))).toEqual([note])
    expect(await as(app, editor, 'co-B', () => app.bus().ask(ListNotes, {}))).toEqual([])
    await expect(as(app, reader, 'co-B', () => app.bus().ask(ListNotes, {}))).rejects.toBeInstanceOf(AuthorizationError)

    // Güvenlik hattı: kimlik, şirket, yetki, doğrulama
    await expect(app.context.run({ companyId: 'co-A' }, () => app.bus().ask(ListNotes, {}))).rejects.toBeInstanceOf(
      AuthenticationError
    )
    await expect(app.context.run({ principal: editor }, () => app.bus().ask(ListNotes, {}))).rejects.toBeInstanceOf(
      MissingCompanyContextError
    )
    await expect(as(app, reader, 'co-A', () => app.bus().dispatch(CreateNote, { title: 'x' }))).rejects.toBeInstanceOf(
      AuthorizationError
    )
    await expect(
      as(app, editor, 'co-A', () => app.bus().dispatch(CreateNote, { title: 42 } as never))
    ).rejects.toBeInstanceOf(ValidationError)

    // Domain hatası: transaction geri alınır, outbox'a olay yazılmaz
    await expect(
      as(app, editor, 'co-A', () => app.bus().dispatch(CreateNote, { title: '   ' }))
    ).rejects.toBeInstanceOf(DomainError)
    expect((await app.database().reader().get<{ n: number }>('SELECT COUNT(*) n FROM core_outbox'))!.n).toBe(1)
    expect((await app.database().reader().get<{ n: number }>('SELECT COUNT(*) n FROM example_notes'))!.n).toBe(1)

    // Kapanış: modüller STOPPED, veritabanı kapalı
    await app.kernel.shutdown()
    expect(
      app
        .modules()
        .status()
        .find((s) => s.id === 'example')!.state
    ).toBe('STOPPED')
    expect(app.database().isOpen).toBe(false)
  })

  it('eşzamanlı istekler bağlamlarını ve transaction’larını karıştırmaz', async () => {
    const setup = await boot()
    await setup.modules().install('example')
    await setup.modules().enable('example')
    await setup.kernel.shutdown()

    const app = await boot()
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        as(app, editor, i % 2 === 0 ? 'co-A' : 'co-B', () => app.bus().dispatch(CreateNote, { title: `not-${i}` }))
      )
    )
    const a = await as(app, editor, 'co-A', () => app.bus().ask(ListNotes, { limit: 100 }))
    const b = await as(app, editor, 'co-B', () => app.bus().ask(ListNotes, { limit: 100 }))
    expect(a).toHaveLength(10)
    expect(b).toHaveLength(10)
    expect(a.every((n) => Number(n.title.split('-')[1]) % 2 === 0)).toBe(true)
    const rows = await app
      .database()
      .reader()
      .all<{ company_id: string; payload: string }>('SELECT company_id, payload FROM core_outbox')
    expect(rows).toHaveLength(20)
    for (const row of rows) {
      const title = (JSON.parse(row.payload) as { title: string }).title
      expect(row.company_id).toBe(Number(title.split('-')[1]) % 2 === 0 ? 'co-A' : 'co-B')
    }
  })

  it('worker profili outbox dispatcher’ı başlatır ve olay commit sonrası teslim edilir (Aşama 5)', async () => {
    const installer = await boot()
    await installer.modules().install('example')
    await installer.modules().enable('example')
    expect(installer.dispatcher().started).toBe(false) // console profili dispatcher çalıştırmaz
    await installer.kernel.shutdown()

    const worker = await boot('worker', { ATLAS_OUTBOX_POLL_MS: '60000' })
    expect(worker.dispatcher().started).toBe(true)
    const note = await as(worker, editor, 'co-A', () => worker.bus().dispatch(CreateNote, { title: 'olay' }))
    const status = () =>
      worker
        .database()
        .reader()
        .get<{ status: string; aggregate_id: string; seq: number }>('SELECT status, aggregate_id, seq FROM core_outbox')
    // Polling 60 sn; teslimatı commit sonrası süreç içi bildirim tetikler
    for (let i = 0; i < 100 && (await status())?.status !== 'done'; i++) await new Promise((r) => setTimeout(r, 10))
    expect(await status()).toEqual({ status: 'done', aggregate_id: note.id, seq: 1 })

    // PDF 10.3 Operations: sağlık raporu ve metrikler
    const report = await worker.health.run()
    expect(report.status).toBe('ok')
    expect(report.checks.map((c) => c.name).sort()).toEqual(['backup', 'database', 'jobs', 'modules', 'outbox'])
    const prometheus = worker.metrics.toPrometheus()
    expect(prometheus).toContain('atlas_outbox_events_total{outcome="done"} 1')
    expect(prometheus).toContain('atlas_db_write_queue_depth 0')
    expect(prometheus).toMatch(
      /atlas_bus_handler_duration_ms_count\{kind="command",name="example.create-note.v1",outcome="ok"\} 1/
    )
    // Dead-letter'daki olay sağlığı 'degraded' yapar (uygulama çalışmaya devam eder)
    await as(worker, editor, 'co-A', () => worker.bus().dispatch(CreateNote, { title: 'ikinci' }))
    const store = worker.container.resolve(MessagingTokens.Outbox)
    await worker.dispatcher().stop()
    await worker
      .database()
      .writer.run("UPDATE core_outbox SET status = 'dead' WHERE rowid = (SELECT MAX(rowid) FROM core_outbox)")
    expect(await store.status(worker.context.now())).toMatchObject({ dead: 1 })
    expect((await worker.health.run()).status).toBe('degraded')
    await worker.kernel.shutdown()
    expect(worker.dispatcher().started).toBe(false)

    const http = await boot('http', { ATLAS_EMBEDDED_WORKER: 'false' })
    expect(http.dispatcher().started).toBe(false)
  })

  it('geçersiz yapılandırma ve zorunlu modül eksikliği uygulamayı açmaz', async () => {
    expect(() =>
      createApplication({ profile: 'console', env: { ATLAS_DB_READERS: 'çok', LOG_LEVEL: 'fatal' } })
    ).toThrow(/ATLAS_DB_READERS/)
    const app = createApplication({
      profile: 'console',
      env: { ATLAS_DB_FILE: join(dir, 'atlas.db'), LOG_LEVEL: 'fatal', ATLAS_REQUIRED_MODULES: 'olmayan' },
    })
    apps.push(app)
    await expect(app.kernel.boot()).rejects.toThrow(/Zorunlu modül "olmayan" bulunamadı/)
    expect(app.kernel.state).toBe('FAILED')
  })
})
