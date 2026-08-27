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
    if (value === undefined || value === null || typeof value !== type) {
      this.fail(
        manifest.slug || '<unknown>',
        `"${field}" is required and must be a ${type}`
      )
    }
  }

  private fail(slug: string, message: string): never {
    throw new Error(`[addon:${slug}] Validation failed — ${message}`)
  }
}
