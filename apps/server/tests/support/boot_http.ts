/**
 * HTTP uygulamasını 'test' ortamında açan önyükleyici (http_worker.ts içinden,
 * Node'un yerel modül yükleyicisiyle çalışır).
 */
import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Ignitor } from '@adonisjs/core/ignitor'
import { RuntimeTokens } from '@atlas/core-runtime'
import { SYSTEM_PRINCIPAL, userPrincipal } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import { SecurityTokens, type IdentityStore, type MembershipStore } from '@atlas/core-security'
import rcContents from '../../adonisrc.ts'
import { createApplication } from '../../start/kernel.ts'
import { atlasApplication, setAtlasApplicationOptions } from '../../http/atlas_state.ts'

const APP_ROOT = new URL('../../', import.meta.url)

export async function bootHttpApp(options: {
  dbFile: string
  identities?: IdentityStore
  memberships?: MembershipStore
  env?: Record<string, string>
  installModules?: string[]
}) {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '0',
    APP_KEY: randomBytes(32).toString('base64url'),
    APP_URL: 'http://127.0.0.1',
    LOG_LEVEL: 'fatal',
    ATLAS_DEV_LOGIN: 'true',
    // Vite geliştirme sunucusu süreç içinde (manifest/derleme gerekmez)
    DEV_MODE: 'true',
    ...options.env,
  })
  const atlasEnv = {
    ...options.env,
    ATLAS_DB_FILE: options.dbFile,
    LOG_LEVEL: process.env.ATLAS_TEST_LOG ?? 'fatal',
    NODE_ENV: 'test',
    ATLAS_DEV_LOGIN: 'true',
  }

  // Modülleri kur ve etkinleştir (etkisi yeniden başlatmada: PDF 5.4)
  if (options.installModules?.length) {
    const installer = createApplication({ profile: 'console', env: atlasEnv })
    await installer.kernel.boot()
    for (const id of options.installModules) {
      await installer.modules().install(id)
      await installer.modules().enable(id)
    }
    await installer.kernel.shutdown()
  }

  setAtlasApplicationOptions({
    env: atlasEnv,
    ...(options.identities ? { identities: options.identities } : {}),
    ...(options.memberships ? { memberships: options.memberships } : {}),
  })
  const importer = (filePath: string) =>
    filePath.startsWith('./') || filePath.startsWith('../')
      ? import(new URL(filePath, APP_ROOT).href)
      : import(filePath)
  const app = new Ignitor(APP_ROOT, { importer }).createApp('web')
  app.rcContents(rcContents)
  app.booting(async () => {
    await import('../../start/env.ts')
  })
  await app.init()
  await app.boot()
  await app.start(async () => {})
  const server = await app.container.make('server')
  await server.boot()
  const router = await app.container.make('router')
  const http: Server = createServer(server.handle.bind(server))
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  const { port } = http.address() as AddressInfo

  const presentation = () => atlasApplication().container.resolve(RuntimeTokens.Presentation)
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    /** Tüm AdonisJS route'ları (ad ve kalıp). */
    routerRoutes: () =>
      Object.values(router.toJSON())
        .flat()
        .map((r) => ({ name: r.name, pattern: r.pattern })),
    moduleRoutes: () =>
      presentation()
        .routes()
        .map((r) => ({ name: r.name, method: r.method, path: r.path })),
    publicModuleRoutes: () =>
      presentation()
        .publicRoutes()
        .map((r) => r.name),
    /** Giriş deneme sınırlayıcısına başarısız denemeler işler (giriş ekranı Aşama 6'da). */
    recordLoginFailures: (account: string, count: number) => {
      const throttle = atlasApplication().container.resolve(SecurityTokens.LoginThrottle)
      for (let i = 0; i < count; i++) throttle.recordFailure({ ip: `198.51.100.${i % 250}`, account })
    },
    /** Komutu sistem kimliğiyle (ya da verilen kullanıcıyla) çalıştırır. */
    dispatchAsSystem: (name: string, input: unknown, companyId?: string, userId?: string) =>
      atlasApplication().context.run(
        { principal: userId ? userPrincipal(userId) : SYSTEM_PRINCIPAL, ...(companyId ? { companyId } : {}) },
        () => atlasApplication().bus().dispatch(defineCommand<unknown, unknown>(name), input)
      ),
    /** Sorguyu sistem kimliğiyle (ya da verilen kullanıcıyla) çalıştırır. */
    queryAsSystem: (name: string, input: unknown, companyId?: string, userId?: string) =>
      atlasApplication().context.run(
        { principal: userId ? userPrincipal(userId) : SYSTEM_PRINCIPAL, ...(companyId ? { companyId } : {}) },
        () => atlasApplication().bus().ask(defineQuery<unknown, unknown>(name), input)
      ),
    close: async () => {
      await new Promise<void>((resolve) => http.close(() => resolve()))
      await app.terminate()
    },
  }
}
