/** Kullanıcı bazlı yetki kuralları (ADR-0036). */

export type Effect = 'allow' | 'deny'
export type AccessLevel = 'none' | 'read' | 'partial' | 'full'

/** Yetki dağıtma izni: rolle verilmez, sistem yöneticisi kişiye modül seçerek verir. */
export const ACCESS_MANAGE = 'base.access.manage'
/** Bütün modüllerin yetkisini dağıtabilen kullanıcının kaydı. */
export const EVERY_MODULE = '*'
/** Bütün şirketleri etkileyen izinler: yalnızca sistem yöneticisi verir. */
const ADMIN_GRANTED = new Set(['base.module.manage'])

export const isAdminGranted = (permission: string) => ADMIN_GRANTED.has(permission)
export const isAssignable = (permission: string) => permission !== ACCESS_MANAGE

const READING = new Set(['read', 'read-all', 'report', 'export'])
const VIEWING = new Set(['read', 'report'])
const actionOf = (permission: string) => permission.slice(permission.lastIndexOf('.') + 1)

/** "Yalnız görüntüleme" seçilince verilen izin mi? Başkasının kayıtlarını görmek ayrıca seçilir. */
export const isViewing = (permission: string) => VIEWING.has(actionOf(permission))

/** Etkin izinler: rollerden gelenler, kişiye verilenler eklenip kişiden alınanlar çıkarılarak. */
export function effectivePermissions(fromRoles: Iterable<string>, overrides: ReadonlyMap<string, Effect>): Set<string> {
  const result = new Set(fromRoles)
  for (const [permission, effect] of overrides) {
    if (effect === 'allow') result.add(permission)
    else result.delete(permission)
  }
  return result
}

/** İstenen durum rolden zaten geliyorsa kişiye özel kayıt tutulmaz; rol değişince kullanıcı da değişir. */
export function overrideFor(wanted: boolean, fromRole: boolean): Effect | undefined {
  if (wanted === fromRole) return undefined
  return wanted ? 'allow' : 'deny'
}

export function levelOf(all: readonly string[], granted: ReadonlySet<string>): AccessLevel {
  const held = all.filter((p) => granted.has(p))
  if (held.length === 0) return 'none'
  if (held.length === all.length) return 'full'
  return held.every((p) => READING.has(actionOf(p))) ? 'read' : 'partial'
}
