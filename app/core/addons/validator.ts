/**
 * Addon Validator
 *
 * Validates addon manifests for structural correctness before
 * the system attempts to load them. Fails fast with clear error messages.
 */

import type { AddonManifest } from './types.ts'

export class AddonValidator {
  /**
   * Validate a single manifest. Throws on invalid structure.
   */
  validate(manifest: AddonManifest): void {
    this.requireField(manifest, 'name', 'string')
    this.requireField(manifest, 'slug', 'string')
    this.requireField(manifest, 'version', 'string')

    if (!/^[a-z][a-z0-9_-]*$/.test(manifest.slug)) {
      this.fail(
        manifest.slug,
        `Slug must be lowercase alphanumeric with hyphens/underscores, got "${manifest.slug}"`
      )
    }

    if (typeof manifest.active !== 'boolean') {
      this.fail(manifest.slug, '"active" must be a boolean')
    }

    if (typeof manifest.installable !== 'boolean') {
      this.fail(manifest.slug, '"installable" must be a boolean')
    }

    if (manifest.depends) {
      this.validateDependencies(manifest)
    }

    if (manifest.sequence !== undefined && typeof manifest.sequence !== 'number') {
      this.fail(manifest.slug, '"sequence" must be a number')
    }

    if (manifest.permissions !== undefined && !Array.isArray(manifest.permissions)) {
      this.fail(manifest.slug, '"permissions" must be an array of file paths')
    }

    if (manifest.schedules !== undefined && !Array.isArray(manifest.schedules)) {
      this.fail(manifest.slug, '"schedules" must be an array of file paths')
    }
  }

  /**
   * Validate that an addon's physical cross-addon imports are explicitly declared in manifest.depends.
   */
  validateUndeclaredDependencies(
    manifest: AddonManifest,
    discoveredAddonSlugs: string[],
    importedAddonSlugs: string[]
  ): void {
    const declaredDeps = new Set(Object.keys(manifest.depends ?? {}))
    declaredDeps.add('base') // base is implicitly foundational

    for (const imported of importedAddonSlugs) {
      if (imported === manifest.slug) continue
      if (discoveredAddonSlugs.includes(imported) && !declaredDeps.has(imported)) {
        console.warn(
          `[atlas:${manifest.slug}] ⚠️ Undeclared cross-addon dependency: imports "${imported}" but "${imported}" is missing in manifest.depends.`
        )
      }
    }
  }

  /**
   * Validate all manifests in batch.
   */
  validateAll(manifests: AddonManifest[]): void {
    const slugs = new Set<string>()

    for (const manifest of manifests) {
      this.validate(manifest)

      if (slugs.has(manifest.slug)) {
        this.fail(manifest.slug, `Duplicate addon slug "${manifest.slug}"`)
      }

      slugs.add(manifest.slug)
    }
  }

  private validateDependencies(manifest: AddonManifest): void {
    for (const [dep, version] of Object.entries(manifest.depends!)) {
      if (!dep || typeof dep !== 'string') {
        this.fail(manifest.slug, 'Dependency key must be a non-empty string')
      }
      if (!version || typeof version !== 'string') {
        this.fail(manifest.slug, `Dependency "${dep}" must have a version string`)
      }
    }
  }

  private requireField(manifest: AddonManifest, field: keyof AddonManifest, type: string): void {
    const value = manifest[field]
    const actualType: string = typeof value
    if (value === undefined || value === null || actualType !== type) {
      this.fail(manifest.slug || '<unknown>', `"${field}" is required and must be a ${type}`)
    }
  }

  private fail(slug: string, message: string): never {
    throw new Error(`[addon:${slug}] Validation failed — ${message}`)
  }
}
