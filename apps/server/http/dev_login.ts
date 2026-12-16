import { userPrincipal, type Principal } from '@atlas/kernel'
import { InMemoryMembershipStore, type IdentityStore, type PermissionRegistry } from '@atlas/core-security'

/**
 * YALNIZCA GELİŞTİRME (ATLAS_DEV_LOGIN=true, NODE_ENV≠production).
 *
 * Giriş ekranı, parola ve roller Aşama 6'da Base modülüyle gelir (PDF 8.5,
 * 12.1). O zamana kadar sayfaları denemek için tek bir geliştirici
 * kullanıcısı vardır: o anda kayıtlı tüm izinlere sahiptir ve tek bir
 * geliştirme şirketinin üyesidir. Üretimde bu seçenek açılırsa uygulama
 * başlamaz (start/kernel.ts).
 */
export const DEV_USER_ID = 'dev'
export const DEV_COMPANY_ID = 'dev-company'

export class DevIdentityStore implements IdentityStore {
  #permissions: PermissionRegistry | undefined

  bind(permissions: PermissionRegistry): void {
    this.#permissions = permissions
  }

  async findPrincipal(userId: string): Promise<Principal | undefined> {
    if (userId !== DEV_USER_ID || !this.#permissions) return undefined
    return userPrincipal(DEV_USER_ID, { permissions: this.#permissions.list().map((p) => p.name) })
  }
}

export function devMemberships(): InMemoryMembershipStore {
  return new InMemoryMembershipStore().grant(DEV_USER_ID, DEV_COMPANY_ID)
}
