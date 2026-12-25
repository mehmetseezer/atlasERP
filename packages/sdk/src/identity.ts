/**
 * Kimlik sağlayıcı portu (PDF 7.5, 8.5, ADR-0008). Kullanıcı, şirket,
 * üyelik ve rol verisi Base modülüne aittir; Core yalnızca bu portu tanımlar.
 * Bir kurulumda tek sağlayıcı olabilir ve yalnızca manifest'inde 'identity'
 * kabiliyetini bildiren core/internal modül sağlayabilir.
 *
 * Parola özeti Core'dadır (core_credentials); sağlayıcı parolayı görmez,
 * yalnızca `CredentialAccess` ile belirler.
 */
export interface IdentityUser {
  readonly id: string
  readonly name: string
  readonly email: string
  readonly isActive: boolean
  readonly locale?: string
}

export interface IdentityCompany {
  readonly id: string
  readonly name: string
}

export interface IdentityProvider {
  findUser(userId: string): Promise<IdentityUser | undefined>
  /** E-posta büyük/küçük harf duyarsız eşleşir. */
  findUserByEmail(email: string): Promise<IdentityUser | undefined>
  /** Yorumdaki `@ad`: e-postanın `@` öncesi. Şirkette tek etkin kişi eşleşmezse undefined. */
  findMember?(handle: string, companyId: string): Promise<IdentityUser | undefined>
  /** Kullanıcının üye olduğu etkin şirketler; varsayılan şirket ilk sırada. */
  companiesOf(userId: string): Promise<readonly IdentityCompany[]>
  isMember(userId: string, companyId: string): Promise<boolean>
  /** Kullanıcının verilen şirketteki rollerinden gelen izinler; '*' bütün izinler demektir. */
  permissionsOf(userId: string, companyId: string): Promise<readonly string[]>
  /** Kurulumdaki etkin şirketler (şirket bazında zamanlanmış işler için). */
  companies(): Promise<readonly IdentityCompany[]>
}

export interface CredentialAccess {
  /** Parola kuralını uygular, özetler ve yazar (aktif yazma transaction'ına katılır). */
  setPassword(userId: string, password: string, options?: { mustChange?: boolean }): Promise<void>
  hasPassword(userId: string): Promise<boolean>
  /** Kullanıcının bütün oturumlarını kapatır (pasife alma, parola değişikliği). */
  revokeSessions(userId: string): Promise<void>
}

export interface IdentityRegistry {
  /** Sağlayıcıyı bağlar ve parola erişimini döner. */
  provide(provider: IdentityProvider): CredentialAccess
}
