import type { ApplicationService } from '@adonisjs/core/types'
import { mountUi } from '@atlas/ui/server'
import { RuntimeTokens } from '@atlas/core-runtime'
import { SecurityTokens } from '@atlas/core-security'
import { createApplication, type Application } from '../start/kernel.ts'
import { atlasApplicationOptions, setAtlasApplication } from './atlas_state.ts'
import { registerShellGlobals } from './shell.ts'
import { DevIdentityStore, devMemberships } from './dev_login.ts'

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
  readonly app: ApplicationService

  constructor(app: ApplicationService) {
    this.app = app
  }

  async boot(): Promise<void> {
    const options = atlasApplicationOptions()
    const devLogin = process.env.ATLAS_DEV_LOGIN === 'true' && !options.identities
    const devIdentities = devLogin ? new DevIdentityStore() : undefined
    const atlas = createApplication({
      profile: 'http',
      ...options,
      ...(devIdentities ? { identities: devIdentities, memberships: options.memberships ?? devMemberships() } : {}),
    })
    setAtlasApplication(atlas)
    this.#atlas = atlas
    await atlas.kernel.boot()
    devIdentities?.bind(atlas.container.resolve(SecurityTokens.Permissions))

    const { default: edge } = await import('edge.js')
    mountUi(edge)
    for (const views of atlas.container.resolve(RuntimeTokens.Presentation).views()) {
      edge.mount(views.disk, views.path)
    }
    registerShellGlobals(edge)
  }

  async shutdown(): Promise<void> {
    if (!this.#atlas) return
    await this.#atlas.kernel.shutdown()
    setAtlasApplication(undefined)
    this.#atlas = undefined
  }
}
