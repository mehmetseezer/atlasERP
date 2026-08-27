/**
 * Addon Scanner
 *
 * Discovers addons by scanning the `addons/` directory for subdirectories
 * containing a valid `manifest.json` file. Returns an unsorted list of
 * addon descriptors for further processing by the resolver.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import type { AddonDescriptor, AddonManifest } from './types.ts'

export class AddonScanner {
  constructor(private readonly basePath: string) {}

  /**
   * Scan the addons directory and return all discovered addon descriptors.
   * Silently skips directories without a valid manifest.
   */
  async scan(): Promise<AddonDescriptor[]> {
    const entries = await fs.readdir(this.basePath, { withFileTypes: true })
    const descriptors: AddonDescriptor[] = []

    for (const entry of entries) {
      if (!entry.isDirectory()) continue

      const addonPath = path.join(this.basePath, entry.name)
      const manifest = await this.readManifest(addonPath)

      if (manifest) {
        descriptors.push({ manifest, path: addonPath })
      }
    }

    return descriptors
  }

  /**
   * Attempt to read and parse a manifest.json from the given directory.
   * Returns null if the file doesn't exist or is malformed.
   */
  private async readManifest(addonPath: string): Promise<AddonManifest | null> {
    const manifestPath = path.join(addonPath, 'manifest.json')

    try {
      const raw = await fs.readFile(manifestPath, 'utf-8')
      return JSON.parse(raw) as AddonManifest
    } catch {
      return null
    }
  }
}
