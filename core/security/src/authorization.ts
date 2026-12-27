import { ConflictError, ValidationError, type Principal, __ } from '@atlas/kernel'

/**
 * Yetki kararı portu (PDF 8.6). Roller şirket bazında olduğundan karar aktif
 * şirketle verilir; principal üzerindeki izin listesi (sistem, testler) şirketten bağımsızdır.
 */
export interface Authorizer {
  can(principal: Principal, permission: string, companyId?: string): boolean | Promise<boolean>
}

export class PrincipalPermissionAuthorizer implements Authorizer {
  can(principal: Principal, permission: string): boolean {
    if (principal.kind === 'system') return true
    return principal.permissions?.includes(permission) ?? false
  }
}

export interface PermissionDefinition {
  readonly name: string
  readonly owner: string
  readonly label?: string
  readonly description?: string
}

const PERMISSION_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/

/** İznin adı ve açıklaması kaynak dilde bildirilir, okunurken çevrilir. */
const localized = (p: PermissionDefinition): PermissionDefinition => ({ ...p, ...(p.label ? { label: __(p.label) } : {}), ...(p.description ? { description: __(p.description) } : {}) })

/** İzin kayıt defteri: ad <modül>.<kaynak>.<eylem>, modül önekli, çakışmasız (PDF 4.9, 5.1). */
export class PermissionRegistry {
  readonly #permissions = new Map<string, PermissionDefinition>()

  define(definition: PermissionDefinition): void {
    if (!PERMISSION_PATTERN.test(definition.name)) {
      throw new ValidationError(__('Geçersiz izin adı "{name}" (<modül>.<kaynak>.<eylem> bekleniyor).', { name: definition.name }))
    }
    if (!definition.name.startsWith(`${definition.owner}.`)) {
      throw new ValidationError(__('"{owner}" modülü yalnızca kendi önekiyle izin tanımlayabilir: {name}', { owner: definition.owner, name: definition.name }))
    }
    const existing = this.#permissions.get(definition.name)
    if (existing) throw new ConflictError(__('İzin "{name}" zaten "{owner}" tarafından tanımlı.', { name: definition.name, owner: existing.owner }))
    this.#permissions.set(definition.name, Object.freeze({ ...definition }))
  }

  has(name: string): boolean {
    return this.#permissions.has(name)
  }

  get(name: string): PermissionDefinition | undefined {
    const found = this.#permissions.get(name)
    return found && localized(found)
  }

  list(owner?: string): PermissionDefinition[] {
    return [...this.#permissions.values()].filter((p) => !owner || p.owner === owner).map(localized)
  }

  removeOwner(owner: string): void {
    for (const [name, def] of this.#permissions) if (def.owner === owner) this.#permissions.delete(name)
  }
}
