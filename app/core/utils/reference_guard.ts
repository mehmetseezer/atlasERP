/**
 * Cross-module deletion reference guard registry.
 * Eliminates direct cross-module `db.from(...)` queries by letting each active addon
 * register its own referential integrity check during `addon.ready()`.
 */

export interface ReferenceCheckResult {
  module: string
  label: string
  count: number
}

export type ReferenceChecker = (entityId: number) => Promise<number>

interface RegisteredGuard {
  module: string
  label: string
  check: ReferenceChecker
}

export class ReferenceGuardRegistry {
  private guards = new Map<string, RegisteredGuard[]>()

  register(entityType: string, module: string, label: string, check: ReferenceChecker): void {
    const list = this.guards.get(entityType) ?? []
    const existingIdx = list.findIndex((g) => g.module === module && g.label === label)
    if (existingIdx >= 0) {
      list[existingIdx] = { module, label, check }
    } else {
      list.push({ module, label, check })
    }
    this.guards.set(entityType, list)
  }

  unregisterModule(module: string): void {
    for (const [entityType, list] of this.guards.entries()) {
      this.guards.set(
        entityType,
        list.filter((g) => g.module !== module)
      )
    }
  }

  async findBlockingReferences(
    entityType: string,
    entityId: number
  ): Promise<ReferenceCheckResult[]> {
    const list = this.guards.get(entityType) ?? []
    if (list.length === 0) return []

    const results = await Promise.all(
      list.map(async (guard) => ({
        module: guard.module,
        label: guard.label,
        count: await guard.check(entityId),
      }))
    )

    return results.filter((r) => r.count > 0)
  }

  async assertCanDelete(entityType: string, entityId: number, displayName?: string): Promise<void> {
    const blocking = await this.findBlockingReferences(entityType, entityId)
    if (blocking.length > 0) {
      const details = blocking.map((b) => `${b.label} (${b.count})`).join(', ')
      const target = displayName ? `"${displayName}"` : `${entityType}#${entityId}`
      throw new Error(`${target} kaydı ilişkili kayıtlar bulunduğu için silinemez: ${details}.`)
    }
  }
}

export const referenceGuard = new ReferenceGuardRegistry()
export default referenceGuard
