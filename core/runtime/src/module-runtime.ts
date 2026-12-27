import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import semver from 'semver'
import { ConflictError, InfrastructureError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { isModuleDefinition, type AdminModule, type ModuleManifest } from '@atlas/sdk'
import { discoverModules } from './discovery.ts'
import type { InstallState, ModuleInstallStore } from './install-store.ts'
import { validateManifest } from './manifest.ts'
import { MigrationRunner } from './migrations.ts'
import {
  createBootContext,
  createRegisterContext,
  createShutdownContext,
  rollbackModule,
  type ModuleContextDeps,
} from './module-context.ts'
import { ModuleRegistry, type ModuleStatus } from './registry.ts'
import { resolveModules } from './resolver.ts'

export interface ModuleRuntimeOptions extends ModuleContextDeps {
  /** Modül kök klasörleri (örn. <repo>/addons). */
  readonly roots: readonly string[]
  readonly coreVersion: string
  readonly sdkVersion: string
  /** Başarısız olursa uygulamanın açılmadığı modüller (PDF 5.6; örn. base). */
  readonly requiredModules?: readonly string[]
  readonly installStore: ModuleInstallStore
  readonly migrations: MigrationRunner
  readonly shutdownTimeoutMs?: number
  /**
   * PDF 5.4: upgrade öncesi otomatik yedek (SQLite: VACUUM INTO). Verilirse
   * bekleyen migration varken upgrade önce bunu çağırır; yedek alınamazsa
   * upgrade yapılmaz. Yedek dosyasının yolunu döner.
   */
  readonly backup?: (label: string) => Promise<string>
  /** Test için değiştirilebilir modül yükleyici. */
  readonly importModule?: (fileUrl: string) => Promise<unknown>
}

export type RuntimeHealth = 'ok' | 'degraded' | 'failed'

export interface RuntimeModuleStatus extends ModuleStatus {
  readonly installState: InstallState
}

export class ModuleRuntimeError extends InfrastructureError {
  override readonly code: string = 'MODULE_RUNTIME_FAILED'
}

interface ScannedModule {
  readonly id: string
  readonly dir: string
  readonly manifest?: ModuleManifest
  readonly error?: string
  readonly phase?: 'discovery' | 'validation'
}

/**
 * Module Runtime (PDF 3.3 adım 4-8, 5.2-5.6): Discovery → Validation →
 * (yalnızca ENABLED) → Resolution → Registration → Boot → READY; kapanışta
 * ters topolojik sıra. Kurulum işlemleri (install/enable/disable/uninstall/
 * upgrade) kalıcı durumu core_modules'te yönetir.
 */
export class ModuleRuntime {
  readonly registry = new ModuleRegistry()
  readonly #options: ModuleRuntimeOptions
  readonly #required: ReadonlySet<string>
  #order: string[] = []
  #installStates = new Map<string, InstallState>()
  readonly #sealedTables = new Map<string, Array<{ reseal(): Promise<number> }>>()
  #started = false
  #startedAt = ''

  constructor(options: ModuleRuntimeOptions) {
    this.#options = options
    this.#required = new Set(options.requiredModules ?? [])
  }

  get order(): readonly string[] {
    return this.#order
  }

  // ───────────────────────── Runtime ─────────────────────────

  async start(): Promise<void> {
    if (this.#started) throw new InfrastructureError('Module Runtime zaten başlatıldı.')
    this.#started = true
    this.#startedAt = this.#options.context.now().toISOString()
    const { logger } = this.#options
    const log = logger.child({ component: 'module-runtime' })

    // 4-5) Discovery + Validation
    for (const scanned of this.#scan()) {
      this.registry.add({
        id: scanned.id,
        dir: scanned.dir,
        ...(scanned.manifest ? { manifest: scanned.manifest } : {}),
      })
      if (scanned.error) this.registry.fail(scanned.id, scanned.phase!, scanned.error)
      else this.registry.transition(scanned.id, 'VALIDATED')
    }

    // Yalnızca ENABLED modüller runtime'a alınır
    const installed = new Map((await this.#options.installStore.list()).map((m) => [m.id, m]))
    this.#installStates = new Map(this.registry.all().map((r) => [r.id, installed.get(r.id)?.state ?? 'NOT_INSTALLED']))
    const candidates = new Map<string, ModuleManifest>()
    for (const record of this.registry.inState('VALIDATED')) {
      const row = installed.get(record.id)
      if (row?.state !== 'ENABLED') continue
      const manifest = record.manifest!
      if (row.version !== manifest.version) {
        this.registry.fail(
          record.id,
          'resolution',
          __('kurulu sürüm {version}, kod sürümü {version2}: upgrade gerekli', { version: row.version, version2: manifest.version })
        )
        continue
      }
      try {
        const pending = await this.#options.migrations.pending(manifest, record.dir)
        if (pending.length > 0) {
          this.registry.fail(
            record.id,
            'resolution',
            `bekleyen migration var (${pending.map((p) => p.name).join(', ')}): upgrade gerekli — node apps/server/bin/console.ts modules:upgrade ${record.id}`
          )
          continue
        }
      } catch (error) {
        this.registry.fail(record.id, 'resolution', (error as Error).message)
        continue
      }
      candidates.set(record.id, manifest)
    }
    // ENABLED ama kodda bulunamayan / doğrulanamayan modüller
    for (const [id, row] of installed) {
      if (row.state === 'ENABLED' && !candidates.has(id) && !this.registry.get(id)) {
        log.warn('etkin modül diskte bulunamadı', { module: id })
      }
    }

    // 6) Resolution
    const resolution = resolveModules(candidates)
    for (const warning of resolution.warnings) log.warn(warning)
    for (const [id, reason] of resolution.failed) this.registry.fail(id, 'resolution', reason)
    for (const id of resolution.order) {
      this.registry.transition(id, 'RESOLVED')
      this.registry.require(id).optionalDependencies = resolution.optionalEdges.get(id) ?? []
    }
    this.#order = [...resolution.order]
    this.#assertRequired('resolution')

    // 7) Registration
    for (const id of this.#order) await this.#register(id)
    this.#assertRequired('registration')

    // 8) Boot
    for (const id of this.#order) await this.#boot(id)
    this.#assertRequired('boot')

    log.info('modüller hazır', {
      ready: this.registry.inState('READY').map((r) => r.id),
      failed: this.registry.inState('FAILED').map((r) => r.id),
      health: this.health(),
    })
  }

  async stop(): Promise<void> {
    const timeout = this.#options.shutdownTimeoutMs ?? 5000
    for (const id of [...this.#order].reverse()) {
      const record = this.registry.get(id)
      if (!record || (record.state !== 'READY' && record.state !== 'REGISTERED')) continue
      this.registry.transition(id, 'STOPPING')
      try {
        if (record.definition?.shutdown && record.manifest) {
          await withTimeout(
            Promise.resolve(record.definition.shutdown(createShutdownContext(record.manifest, this.#options))),
            timeout,
            `${id}.shutdown`
          )
        }
      } catch (error) {
        this.#options.logger.error('modül kapatılamadı', { module: id, error })
      } finally {
        rollbackModule(id, this.#options)
        this.registry.transition(id, 'STOPPED')
      }
    }
  }

  health(): RuntimeHealth {
    const failed = this.registry.inState('FAILED')
    if (failed.some((r) => this.#required.has(r.id))) return 'failed'
    const enabledFailed = failed.filter(
      (r) =>
        this.#installStates.get(r.id) === 'ENABLED' ||
        r.failure?.phase === 'discovery' ||
        r.failure?.phase === 'validation'
    )
    return enabledFailed.length > 0 ? 'degraded' : 'ok'
  }

  status(): RuntimeModuleStatus[] {
    return this.registry.status().map((s) => ({ ...s, installState: this.#installStates.get(s.id) ?? 'NOT_INSTALLED' }))
  }

  /** Yönetim ekranı için modül listesi: çalışma ve kurulum durumu, sürüm, bağımlılıklar. */
  async modulesInfo(): Promise<AdminModule[]> {
    const installed = new Map((await this.#options.installStore.list()).map((m) => [m.id, m]))
    const manifests = this.#manifests()
    const stateOf = (id: string): InstallState => installed.get(id)?.state ?? 'NOT_INSTALLED'
    return this.status().map((s) => {
      const manifest = this.registry.get(s.id)?.manifest
      return {
        id: s.id,
        name: manifest ? __(manifest.name) : s.id,
        version: s.version,
        trust: manifest?.trust,
        state: s.state,
        installState: s.installState,
        installedAt: installed.get(s.id)?.installedAt ?? null,
        ...(s.failure ? { failure: s.failure.reason } : {}),
        dependencies: manifest ? Object.keys(manifest.dependencies.required) : [],
        nextState: stateOf(s.id),
        locked: this.#isLocked(s.id, manifest),
        opensWith: openingOrder(s.id, manifests).filter((id) => id !== s.id && stateOf(id) !== 'ENABLED'),
        closesWith: closingOrder(s.id, manifests).filter((id) => id !== s.id && stateOf(id) === 'ENABLED'),
      }
    })
  }

  #manifests(): Map<string, ModuleManifest> {
    return new Map(this.registry.all().flatMap((r) => (r.manifest ? [[r.id, r.manifest] as const] : [])))
  }

  /** Kimlik ve yönetim ekranları core güvenli modüldedir; kapatılırsa uygulamaya girilemez. */
  #isLocked(id: string, manifest: ModuleManifest | undefined): boolean {
    return this.#required.has(id) || manifest?.trust === 'core'
  }

  isAvailable(id: string): boolean {
    const state = this.registry.get(id)?.state
    return state === 'READY' || state === 'BOOTING'
  }

  async #register(id: string): Promise<void> {
    const record = this.registry.require(id)
    const manifest = record.manifest!
    const brokenDep = Object.keys(manifest.dependencies.required).find(
      (dep) => this.registry.get(dep)?.state !== 'REGISTERED'
    )
    if (brokenDep) {
      this.registry.fail(id, 'registration', __('required bağımlılık kayıt olamadı: {brokenDep}', { brokenDep }))
      return
    }
    const scope = this.#options.root.createScope(id)
    try {
      const imported = await (this.#options.importModule ?? ((url) => import(url)))(
        pathToFileURL(join(record.dir, manifest.entry)).href
      )
      const definition = (imported as { default?: unknown }).default
      if (!isModuleDefinition(definition)) {
        throw new ValidationError(__('{id}: entry dosyasının varsayılan export’u bir ModuleDefinition değil.', { id }))
      }
      record.definition = definition
      record.scope = scope
      const sealedTables: Array<{ reseal(): Promise<number> }> = []
      this.#sealedTables.set(id, sealedTables)
      await definition.register(
        createRegisterContext(
          manifest,
          scope,
          {
            ...this.#options,
            sealedTables,
            modulesInfo: () => this.modulesInfo(),
            setModuleEnabled: (module, enabled) => this.setEnabled(module, enabled),
            startedAt: this.#startedAt,
          },
          record.dir
        )
      )
      this.registry.transition(id, 'REGISTERED')
    } catch (error) {
      rollbackModule(id, this.#options)
      this.registry.fail(id, 'registration', (error as Error).message)
      this.#options.logger.error('modül kaydı başarısız', { module: id, error })
    }
  }

  async #boot(id: string): Promise<void> {
    const record = this.registry.require(id)
    if (record.state !== 'REGISTERED') return
    const manifest = record.manifest!
    const brokenDep = Object.keys(manifest.dependencies.required).find(
      (dep) => this.registry.get(dep)?.state !== 'READY'
    )
    if (brokenDep) {
      rollbackModule(id, this.#options)
      this.registry.fail(id, 'boot', __('required bağımlılık hazır değil: {brokenDep}', { brokenDep }))
      return
    }
    this.registry.transition(id, 'BOOTING')
    try {
      // Şifreleme eklenmeden önceki değerler ve eski anahtarla yazılanlar, modül hizmete girmeden yenilenir.
      let resealed = 0
      for (const table of this.#sealedTables.get(id) ?? []) resealed += await table.reseal()
      if (resealed) this.#options.logger.info('hassas alanlar etkin anahtarla şifrelendi', { module: id, rows: resealed })
      await record.definition!.boot?.(
        createBootContext(manifest, record.scope!, this.#options, (dep) => this.isAvailable(dep))
      )
      this.registry.transition(id, 'READY')
    } catch (error) {
      rollbackModule(id, this.#options)
      this.registry.fail(id, 'boot', (error as Error).message)
      this.#options.logger.error('modül boot başarısız', { module: id, error })
    }
  }

  #assertRequired(phase: string): void {
    for (const id of this.#required) {
      const record = this.registry.get(id)
      if (!record) throw new ModuleRuntimeError(__('Zorunlu modül "{id}" bulunamadı.', { id }))
      if (record.state === 'FAILED') {
        throw new ModuleRuntimeError(__('Zorunlu modül "{id}" {phase} aşamasında başarısız: {reason}', { id, phase, reason: record.failure?.reason }), {
          details: { module: id, phase },
        })
      }
      if (this.#installStates.get(id) !== 'ENABLED') {
        throw new ModuleRuntimeError(
          __('Zorunlu modül "{id}" etkin değil ({id2}).', { id, id2: this.#installStates.get(id) ?? 'NOT_INSTALLED' })
        )
      }
    }
  }

  // ───────────────────────── Kurulum işlemleri (PDF 5.4) ─────────────────────────

  async install(id: string): Promise<string[]> {
    const { manifest, dir } = this.#validModule(id)
    const store = this.#options.installStore
    const current = await store.stateOf(id)
    if (current !== 'NOT_INSTALLED' && current !== 'UNINSTALLED')
      throw new ConflictError(__('{id} zaten kurulu ({current}).', { id, current }))
    await this.#assertDependenciesInstalled(manifest, ['INSTALLED', 'ENABLED', 'DISABLED'])
    // Migration'lar, şema denetimi ve kurulum kaydı tek transaction: biri başarısızsa hiçbiri kalmaz
    return this.#options.tx.transaction(async () => {
      const applied = await this.#options.migrations.run(manifest, dir)
      await store.upsert(id, manifest.version, 'INSTALLED')
      return applied
    })
  }

  async enable(id: string): Promise<void> {
    const { manifest, dir } = this.#validModule(id)
    const store = this.#options.installStore
    const current = await store.stateOf(id)
    if (current !== 'INSTALLED' && current !== 'DISABLED')
      throw new ConflictError(__('{id} etkinleştirilemez ({current}).', { id, current }))
    await this.#assertDependenciesInstalled(manifest, ['ENABLED'])
    if ((await this.#options.migrations.pending(manifest, dir)).length > 0) {
      throw new ConflictError(__('{id}: bekleyen migration var; önce upgrade çalıştırın.', { id }))
    }
    const version = await this.#installedVersion(id)
    await this.#options.tx.transaction(() => store.upsert(id, version, 'ENABLED'))
  }

  async disable(id: string): Promise<void> {
    const store = this.#options.installStore
    const current = await store.stateOf(id)
    if (current !== 'ENABLED') throw new ConflictError(__('{id} etkin değil ({current}).', { id, current }))
    await this.#assertNoDependents(id, ['ENABLED'])
    const version = await this.#installedVersion(id)
    await this.#options.tx.transaction(() => store.upsert(id, version, 'DISABLED'))
  }

  /**
   * Yönetim ekranının aç/kapat işlemi: açarken eksik bağımlılıkları da kurar ve açar, kapatırken bağlı modülleri de
   * kapatır. Hepsi tek transaction'dadır; etkisi yeniden başlatmada görülür. Değişen modülleri işlem sırasıyla döner.
   */
  async setEnabled(id: string, enabled: boolean): Promise<string[]> {
    const manifests = this.#manifests()
    if (!manifests.has(id)) throw new NotFoundError(__('Modül "{id}" bulunamadı.', { id }))
    if (!enabled && this.#isLocked(id, manifests.get(id))) throw new ConflictError(__('{name} kapatılamaz.', { name: manifests.get(id)!.name }))
    const store = this.#options.installStore
    return this.#options.tx.transaction(async () => {
      const changed: string[] = []
      for (const next of enabled ? openingOrder(id, manifests) : closingOrder(id, manifests)) {
        const state = await store.stateOf(next)
        if ((state === 'ENABLED') === enabled) continue
        if (enabled) {
          if (state === 'NOT_INSTALLED' || state === 'UNINSTALLED') await this.install(next)
          await this.enable(next)
        } else if (state === 'ENABLED') await this.disable(next)
        else continue
        changed.push(next)
      }
      return changed
    })
  }

  /** Veri varsayılan olarak korunur (PDF 5.4); --purge-data Aşama 7 CLI'ında. */
  async uninstall(id: string): Promise<void> {
    const store = this.#options.installStore
    const current = await store.stateOf(id)
    if (current === 'NOT_INSTALLED' || current === 'UNINSTALLED') throw new ConflictError(__('{id} kurulu değil.', { id }))
    if (current === 'ENABLED') throw new ConflictError(__('{id} önce devre dışı bırakılmalı.', { id }))
    await this.#assertNoDependents(id, ['INSTALLED', 'ENABLED', 'DISABLED'])
    const version = await this.#installedVersion(id)
    await this.#options.tx.transaction(() => store.upsert(id, version, 'UNINSTALLED'))
  }

  async upgrade(id: string): Promise<string[]> {
    const { manifest, dir } = this.#validModule(id)
    const store = this.#options.installStore
    const row = (await store.list()).find((m) => m.id === id)
    if (!row || row.state === 'UNINSTALLED') throw new ConflictError(__('{id} kurulu değil.', { id }))
    if (semver.lt(manifest.version, row.version)) {
      throw new ConflictError(__('{id}: sürüm düşürme desteklenmez ({version} → {version2}).', { id, version: row.version, version2: manifest.version }))
    }
    const pending = await this.#options.migrations.pending(manifest, dir)
    if (pending.length > 0 && this.#options.backup) {
      const path = await this.#options.backup(`${id}-${row.version}-to-${manifest.version}`)
      this.#options.logger.info('upgrade öncesi yedek alındı', { module: id, backup: path })
    }
    return this.#options.tx.transaction(async () => {
      const applied = await this.#options.migrations.run(manifest, dir)
      await store.upsert(id, manifest.version, row.state)
      return applied
    })
  }

  /** Modülün şu anki kurulum durumu ve diskte bekleyen migration'ları (başlangıçtaki durum için status()). */
  async databaseState(id: string): Promise<{ installState: InstallState; pending: string[] }> {
    const { manifest, dir } = this.#validModule(id)
    const pending = await this.#options.migrations.pending(manifest, dir)
    return { installState: await this.#options.installStore.stateOf(id), pending: pending.map((p) => p.name) }
  }

  /** Diskteki modüllerin doğrulama sonucu (module:validate için). */
  scan(): Array<{ id: string; dir: string; ok: boolean; error?: string; manifest?: ModuleManifest }> {
    return this.#scan().map((s) => ({
      id: s.id,
      dir: s.dir,
      ok: !s.error,
      ...(s.error ? { error: s.error } : {}),
      ...(s.manifest ? { manifest: s.manifest } : {}),
    }))
  }

  #scan(): ScannedModule[] {
    const { coreVersion, sdkVersion } = this.#options
    return discoverModules(this.#options.roots).map((found): ScannedModule => {
      if (found.error) return { id: found.folderName, dir: found.dir, error: found.error, phase: 'discovery' }
      const result = validateManifest(found.raw, {
        folderName: found.folderName,
        moduleDir: found.dir,
        coreVersion,
        sdkVersion,
      })
      if (!result.ok) {
        const error = (__('manifest geçersiz:') + ' ') + result.issues.map((i) => `${i.path}: ${i.message}`).join('; ')
        return { id: found.folderName, dir: found.dir, error, phase: 'validation' }
      }
      const files = MigrationRunner.filesOf(found.dir)
      const ownership = MigrationRunner.ownershipIssues(result.manifest, files)
      if (ownership.length > 0) {
        const error = 'migration sahiplik ihlali: ' + ownership.map((i) => `${i.path}: ${i.message}`).join('; ')
        return { id: found.folderName, dir: found.dir, error, phase: 'validation' }
      }
      const portability = MigrationRunner.portabilityIssues(files)
      if (portability.length > 0) {
        const error = (__('migration taşınabilirlik ihlali:') + ' ') + portability.map((i) => `${i.path}: ${i.message}`).join('; ')
        return { id: found.folderName, dir: found.dir, error, phase: 'validation' }
      }
      return { id: found.folderName, dir: found.dir, manifest: result.manifest }
    })
  }

  #validModule(id: string): { manifest: ModuleManifest; dir: string } {
    const scanned = this.#scan().find((s) => s.id === id)
    if (!scanned) throw new NotFoundError(__('Modül "{id}" bulunamadı.', { id }))
    if (scanned.error || !scanned.manifest) throw new ValidationError(`${id}: ${scanned.error}`)
    return { manifest: scanned.manifest, dir: scanned.dir }
  }

  async #installedVersion(id: string): Promise<string> {
    const row = (await this.#options.installStore.list()).find((m) => m.id === id)
    if (!row) throw new NotFoundError(__('{id} kurulu değil.', { id }))
    return row.version
  }

  async #assertDependenciesInstalled(manifest: ModuleManifest, allowed: readonly InstallState[]): Promise<void> {
    const installed = new Map((await this.#options.installStore.list()).map((m) => [m.id, m]))
    for (const [dep, range] of Object.entries(manifest.dependencies.required)) {
      const row = installed.get(dep)
      if (!row || !allowed.includes(row.state)) {
        throw new ConflictError(
          __('{id}: required bağımlılık "{dep}" uygun durumda değil ({state}).', { id: manifest.id, dep, state: row?.state ?? 'NOT_INSTALLED' })
        )
      }
      if (!semver.satisfies(row.version, range)) {
        throw new ConflictError(__('{id}: "{dep}" sürümü {version}, beklenen {range}.', { id: manifest.id, dep, version: row.version, range }))
      }
    }
  }

  async #assertNoDependents(id: string, states: readonly InstallState[]): Promise<void> {
    const installed = new Map((await this.#options.installStore.list()).map((m) => [m.id, m.state]))
    const dependents = this.#scan()
      .filter((s) => s.manifest && id in s.manifest.dependencies.required)
      .filter((s) => states.includes(installed.get(s.id) ?? 'NOT_INSTALLED'))
      .map((s) => s.id)
    if (dependents.length > 0)
      throw new ConflictError(__('{id} şu modüllerin required bağımlılığı: {dependents}', { id, dependents: dependents.join(', ') }))
  }
}

/** Modül ve zorunlu bağımlılıkları; bağımlılık önce. */
function openingOrder(id: string, manifests: ReadonlyMap<string, ModuleManifest>, seen = new Set<string>()): string[] {
  if (seen.has(id)) return []
  seen.add(id)
  const required = Object.keys(manifests.get(id)?.dependencies.required ?? {})
  return [...required.flatMap((dep) => openingOrder(dep, manifests, seen)), id]
}

/** Modül ve ona zorunlu bağlı modüller; bağlı olan önce. */
function closingOrder(id: string, manifests: ReadonlyMap<string, ModuleManifest>, seen = new Set<string>()): string[] {
  if (seen.has(id)) return []
  seen.add(id)
  const dependents = [...manifests].filter(([, m]) => id in m.dependencies.required).map(([other]) => other)
  return [...dependents.flatMap((other) => closingOrder(other, manifests, seen)), id]
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} ${ms} ms içinde bitmedi`)), ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}
