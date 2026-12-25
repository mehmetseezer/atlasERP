/** module.json şeması (PDF 5.1). */
export type ModuleTrust = 'core' | 'internal' | 'external'
export type DataScope = 'global' | 'company' | 'shared' | 'user'

/**
 * Core'a kayıt yapılacak kabiliyetler. Servis, command/query ve permission
 * kaydı her modülde serbesttir; aşağıdakiler bildirilmeden kullanılamaz.
 */
export const MODULE_CAPABILITIES = [
  'routes',
  'views',
  'migrations',
  'events',
  'navigation',
  'cli',
  'jobs',
  'extensions',
  /** Arka plan işlerinde e-posta gönderme ve posta kutusu okuma (`JobContext.mail`). */
  'mail',
  /** Kimlik sağlayıcı (kullanıcı, şirket, rol); yalnızca core/internal ve tek modül. */
  'identity',
  /** Yönetim portu (numara serileri, modül listesi, denetim kaydı); yalnızca core güvenli tek modül. */
  'administration',
] as const
export type ModuleCapability = (typeof MODULE_CAPABILITIES)[number]

export interface ModuleTableDeclaration {
  readonly name: string
  readonly scope: DataScope
}

export interface ModuleManifest {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly entry: string
  readonly trust: ModuleTrust
  readonly platform: { readonly core: string; readonly sdk: string }
  readonly dependencies: {
    readonly required: Readonly<Record<string, string>>
    readonly optional: Readonly<Record<string, string>>
  }
  readonly capabilities: readonly ModuleCapability[]
  readonly data: { readonly tablePrefix: string; readonly tables: readonly ModuleTableDeclaration[] }
  readonly events: {
    readonly publishes: ReadonlyArray<{ readonly name: string; readonly realtime?: boolean }>
    readonly subscribes: readonly string[]
  }
  readonly permissions: readonly string[]
}
