import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Container, ExecutionContext, Logger, UlidGenerator } from '@atlas/core-kernel'
import { ScopedModelAdapter, SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { PermissionRegistry, PrincipalPermissionAuthorizer } from '@atlas/core-security'
import { EventRegistry, MessageBus } from '@atlas/core-messaging'
import { ExtensionRegistry, JobQueue, ParameterStore, SequenceService } from '@atlas/core-services'
import { MigrationRunner, ModuleInstallStore, ModuleRuntime, PresentationRegistry, type ModuleRuntimeOptions } from '../src/index.ts'

export interface FixtureModule {
  id: string
  manifest?: Record<string, unknown>
  /** index.mjs gövdesi; varsayılan boş register. */
  code?: string
  migrations?: Record<string, string>
  rawManifest?: string
}

export function manifestFor(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    name: id,
    version: '1.0.0',
    entry: './index.mjs',
    trust: 'internal',
    platform: { core: '^1.0.0', sdk: '^1.0.0' },
    ...extra,
  }
}

export async function createWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-runtime-'))
  const addons = join(dir, 'addons')
  mkdirSync(addons)

  const addModule = (module: FixtureModule) => {
    const moduleDir = join(addons, module.id)
    mkdirSync(moduleDir, { recursive: true })
    writeFileSync(join(moduleDir, 'module.json'), module.rawManifest ?? JSON.stringify(module.manifest ?? manifestFor(module.id)))
    writeFileSync(join(moduleDir, 'index.mjs'), module.code ?? 'export default { register() {} }')
    if (module.migrations) {
      mkdirSync(join(moduleDir, 'infrastructure', 'migrations'), { recursive: true })
      for (const [name, sql] of Object.entries(module.migrations)) {
        writeFileSync(join(moduleDir, 'infrastructure', 'migrations', name), sql)
      }
    }
    return moduleDir
  }

  const db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  const context = new ExecutionContext()
  const ids = new UlidGenerator()
  const tx = new TransactionManager({ database: db, context, ids })
  const logger = new Logger({ level: 'fatal' })
  const models = new ScopedModelAdapter({ database: db, tx, context })

  const createRuntime = (overrides: Partial<ModuleRuntimeOptions> = {}) => {
    const root = new Container()
    const permissions = new PermissionRegistry()
    const presentation = new PresentationRegistry()
    let runtime: ModuleRuntime | undefined
    const manifestOf = (owner: string) => runtime?.registry.get(owner)?.manifest
    const events = new EventRegistry({
      canPublish: (owner, name) => manifestOf(owner)?.events.publishes.some((e) => e.name === name) ?? false,
      canSubscribe: (owner, name) => manifestOf(owner)?.events.subscribes.includes(name) ?? false,
    })
    const sequences = new SequenceService({ tx, context })
    const jobs = new JobQueue({ tx, context, ids })
    const extensions = new ExtensionRegistry({ context })
    const parameters = new ParameterStore({ tx, context })
    const bus = new MessageBus({ context, tx, ids, logger, authorizer: new PrincipalPermissionAuthorizer(), events, sequences, jobs, extensions, parameters })
    runtime = new ModuleRuntime({
      root,
      context,
      tx,
      models,
      bus,
      events,
      permissions,
      presentation,
      sequences,
      jobs,
      extensions,
      parameters,
      logger,
      roots: [addons],
      coreVersion: '1.0.0',
      sdkVersion: '1.0.0',
      installStore: new ModuleInstallStore({ tx, context }),
      migrations: new MigrationRunner({ tx, context }),
      ...overrides,
    })
    return { runtime, root, permissions, bus, events, presentation, logger, ids, sequences, extensions }
  }

  /** Modülleri bağımlılık sırasıyla kurar ve etkinleştirir. */
  const installAndEnable = async (...ids: string[]) => {
    const { runtime } = createRuntime()
    for (const id of ids) {
      await runtime.install(id)
      await runtime.enable(id)
    }
  }

  return {
    dir,
    addons,
    db,
    context,
    ids,
    logger,
    tx,
    addModule,
    createRuntime,
    installAndEnable,
    cleanup: async () => {
      await db.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
