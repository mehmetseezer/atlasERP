import type { Server as HttpServer } from 'node:http'
import type { ApplicationService } from '@adonisjs/core/types'
import { mountUi } from '@atlas/ui/server'
import { __, currentLocale, translateStored } from '@atlas/kernel'
import { RuntimeTokens } from '@atlas/core-runtime'
import { createApplication, type Application } from '../start/kernel.ts'
import { atlasApplicationOptions, setAtlasApplication } from './atlas_state.ts'
import { registerShellGlobals } from './shell.ts'
import { registerLocaleGlobals } from './locale_routes.ts'
import { registerPhotoGlobals } from './photo_routes.ts'
import { DISPLAY_GLOBALS, registerSettingsGlobals } from './settings_routes.ts'
import { startRealtime } from './realtime.ts'
import { RESTART_EXIT_CODE, isSupervised } from '../bin/supervise.ts'
import type { RealtimeRelay } from '@atlas/core-services'
import { DEV_COMPANY_ID, DEV_USER_ID } from './dev_login.ts'

const RESTART_LIMIT_MS = 15_000

/**
 * Atlas Kernel'ı AdonisJS yaşam döngüsüne bağlar (PDF 3.3, 3.8).
 *
 * boot: Atlas 'http' profiliyle 1-8. adımları çalıştırır (Config → Foundation
 * → Veritabanı → Discovery → Validation → Resolution → Registration → Boot).
 * Kernel READY olmadan route'lar bağlanmaz ve HTTP dinlemeye başlamaz (adım 9).
 * shutdown: AdonisJS önce HTTP'yi boşaltır (drain), ardından modüller ters
 * topolojik sırayla, veritabanı en son kapanır.
 */
export default class AtlasProvider {
  #atlas: Application | undefined
  #relay: RealtimeRelay | undefined
  readonly app: ApplicationService

  constructor(app: ApplicationService) {
    this.app = app
  }

  async boot(): Promise<void> {
    const options = atlasApplicationOptions()
    const devLogin = process.env.ATLAS_DEV_LOGIN === 'true' && !options.identities
    const atlas = createApplication({
      profile: 'http',
      ...(isSupervised() ? { restart: () => this.#restart() } : {}),
      ...options,
      ...(devLogin ? { devLogin: { userId: DEV_USER_ID, companyId: DEV_COMPANY_ID } } : {}),
    })
    setAtlasApplication(atlas)
    this.#atlas = atlas
    await atlas.kernel.boot()

    const { default: edge } = await import('edge.js')
    mountUi(edge, { translate: __, stored: translateStored, locale: currentLocale, formats: DISPLAY_GLOBALS })
    for (const views of atlas.container.resolve(RuntimeTokens.Presentation).views()) {
      edge.mount(views.disk, views.path)
    }
    registerShellGlobals(edge)
    registerLocaleGlobals(edge)
    registerSettingsGlobals(edge)
    registerPhotoGlobals(edge)
  }

  /** PDF 14.5: canlı iletim relay'i HTTP dinlemeye başlamadan hemen önce açılır. */
  async start(): Promise<void> {
    if (this.#atlas) this.#relay = await startRealtime(this.app, this.#atlas)
  }

  /**
   * Yanıt gönderildikten sonra düzenli kapanır; gözetmen (bin/supervise.ts) süreci yeniden açar. Canlı iletim (SSE)
   * bağlantıları kendiliğinden kapanmadığından açıkça kesilir.
   */
  #restart(): void {
    setTimeout(async () => {
      const server = await this.app.container.make('server')
      const cut = setInterval(() => (server.getNodeServer() as HttpServer | undefined)?.closeAllConnections(), 1000)
      await Promise.race([this.app.terminate(), new Promise((resolve) => setTimeout(resolve, RESTART_LIMIT_MS))])
      clearInterval(cut)
      process.exit(RESTART_EXIT_CODE)
    }, 300)
  }

  async shutdown(): Promise<void> {
    await this.#relay?.stop()
    this.#relay = undefined
    if (!this.#atlas) return
    await this.#atlas.kernel.shutdown()
    setAtlasApplication(undefined)
    this.#atlas = undefined
  }
}
