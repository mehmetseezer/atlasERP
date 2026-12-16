import type { SessionStoreFactory } from '@adonisjs/session/types'
import { SecurityTokens } from '@atlas/core-security'
import { atlasApplication } from './atlas_state.ts'

/**
 * AdonisJS oturum sürücüsü → Core'un core_sessions deposu (PDF 8.5).
 * Depo her istekte Atlas container'ından çözülür.
 */
export const atlasSessionStore: SessionStoreFactory = () => {
  const store = () => atlasApplication().container.resolve(SecurityTokens.Sessions)
  return {
    read: (id) => store().read(id) as never,
    write: (id, data) => store().write(id, data),
    destroy: (id) => store().destroy(id),
    touch: (id) => store().touch(id),
  }
}
