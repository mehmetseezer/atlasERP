import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  type AtlasLicense,
  type AtlasLicensePayload,
  type LicensePlan,
  PLAN_DEFAULT_ADDONS,
} from './types.ts'
import {
  LicenseExpiredError,
  LicenseInvalidSignatureError,
  LicenseModuleRestrictedError,
  LicenseUserLimitExceededError,
} from './errors.ts'

/**
 * Deterministic JSON stringifier to guarantee signature consistency
 * regardless of key ordering or whitespace.
 */
function canonicalStringify(obj: any): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj)
  }
  if (Array.isArray(obj)) {
    return '[' + obj.map(canonicalStringify).join(',') + ']'
  }
  const keys = Object.keys(obj).sort()
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalStringify(obj[k])).join(',') + '}'
}

export class LicenseManager {
  private activeLicense: AtlasLicense | null = null
  private defaultSecret: string

  constructor(defaultSecret?: string) {
    const resolvedSecret =
      defaultSecret || process.env.ATLAS_LICENSE_SECRET || process.env.APP_KEY || ''

    if (!resolvedSecret && process.env.NODE_ENV === 'production') {
      throw new Error(
        'ATLAS_LICENSE_SECRET or APP_KEY must be configured in production environment.'
      )
    }

    this.defaultSecret = resolvedSecret || 'atlas-dev-only-signing-secret'
  }

  /**
   * Produce a HMAC-SHA256 signature for canonical license payload
   */
  signPayload(payload: AtlasLicensePayload, secretKey = this.defaultSecret): string {
    return crypto.createHmac('sha256', secretKey).update(canonicalStringify(payload)).digest('hex')
  }

  /**
   * Verify whether the license signature is genuine and untampered
   */
  verifySignature(license: AtlasLicense, secretKey = this.defaultSecret): boolean {
    const { signature, ...payload } = license
    if (!signature || typeof signature !== 'string') {
      return false
    }

    const expectedSignature = this.signPayload(payload, secretKey)
    if (signature.length !== expectedSignature.length) {
      return false
    }

    return crypto.timingSafeEqual(
      Buffer.from(signature, 'hex'),
      Buffer.from(expectedSignature, 'hex')
    )
  }

  /**
   * Generate and sign a new Atlas Commercial License
   */
  generateLicense(
    options: {
      tenantId?: string
      customerName: string
      plan?: LicensePlan
      allowedAddons?: string[]
      maxUsers?: number
      maxCompanies?: number
      maxInvoicesPerMonth?: number | null
      expiresDays?: number | null
      expiresAt?: string | null
      meta?: Record<string, any>
    },
    secretKey = this.defaultSecret
  ): AtlasLicense {
    const plan: LicensePlan = options.plan || 'community'
    const tenantId = options.tenantId || crypto.randomUUID()
    const issuedAt = new Date().toISOString()

    let expiresAt: string | null = null
    if (options.expiresAt !== undefined) {
      expiresAt = options.expiresAt
    } else if (typeof options.expiresDays === 'number') {
      const exp = new Date()
      exp.setDate(exp.getDate() + options.expiresDays)
      expiresAt = exp.toISOString()
    }

    const addons =
      options.allowedAddons && options.allowedAddons.length > 0
        ? [...new Set(options.allowedAddons)]
        : PLAN_DEFAULT_ADDONS[plan] || []

    // Ensure 'base' is always present in any license
    if (!addons.includes('base')) {
      addons.unshift('base')
    }

    const payload: AtlasLicensePayload = {
      tenantId,
      customerName: options.customerName,
      plan,
      allowedAddons: addons,
      limits: {
        maxUsers: options.maxUsers ?? (plan === 'enterprise' ? 100 : plan === 'pro' ? 25 : 5),
        maxCompanies: options.maxCompanies ?? (plan === 'enterprise' ? 10 : 1),
        maxInvoicesPerMonth: options.maxInvoicesPerMonth ?? null,
      },
      issuedAt,
      expiresAt,
      meta: options.meta || {},
    }

    const signature = this.signPayload(payload, secretKey)
    return { ...payload, signature }
  }

  /**
   * Set or load the active runtime license.
   * If no source is provided, attempts to load from ATLAS_LICENSE_KEY,
   * atlas.license file, or defaults to a free Community Development license.
   */
  loadLicense(source?: string | AtlasLicense, secretKey = this.defaultSecret): AtlasLicense {
    let license: AtlasLicense | null = null

    if (source && typeof source === 'object') {
      license = source
    } else if (typeof source === 'string') {
      // Check if source is a file path
      if (fs.existsSync(source)) {
        const raw = fs.readFileSync(source, 'utf-8')
        license = JSON.parse(raw)
      } else {
        // Assume source is raw JSON string or base64
        try {
          license = JSON.parse(source)
        } catch {
          const decoded = Buffer.from(source, 'base64').toString('utf-8')
          license = JSON.parse(decoded)
        }
      }
    } else {
      // Auto-discover from environment or project root
      if (process.env.ATLAS_LICENSE_KEY) {
        return this.loadLicense(process.env.ATLAS_LICENSE_KEY, secretKey)
      }

      const defaultFilePath = path.join(process.cwd(), 'atlas.license')
      if (fs.existsSync(defaultFilePath)) {
        return this.loadLicense(defaultFilePath, secretKey)
      }

      // Default fallback: Enterprise in development/test so all modules work out-of-the-box;
      // strict Community edition in production when no license key/file is configured.
      const fallbackPlan: LicensePlan =
        (process.env.ATLAS_DEFAULT_PLAN as LicensePlan | undefined) ||
        (process.env.NODE_ENV === 'production' ? 'community' : 'enterprise')

      license = this.generateLicense(
        {
          customerName:
            fallbackPlan === 'enterprise'
              ? 'Atlas Enterprise / Dev Organization'
              : 'Atlas Community Organization',
          plan: fallbackPlan,
          maxUsers: fallbackPlan === 'enterprise' ? 100 : 10,
          maxCompanies: fallbackPlan === 'enterprise' ? 10 : 1,
          expiresDays: null,
        },
        secretKey
      )
    }

    if (!license) {
      throw new Error('Atlas lisansı çözümlenemedi.')
    }

    // Validate signature
    if (!this.verifySignature(license, secretKey)) {
      throw new LicenseInvalidSignatureError()
    }

    // Check expiration
    if (license.expiresAt) {
      const expDate = new Date(license.expiresAt).getTime()
      if (Date.now() > expDate) {
        throw new LicenseExpiredError(license.expiresAt)
      }
    }

    this.activeLicense = license
    return license
  }

  /**
   * Get the active license or initialize with default community
   */
  getLicense(): AtlasLicense {
    if (!this.activeLicense) {
      this.loadLicense()
    }
    return this.activeLicense!
  }

  /**
   * Explicitly set active license for testing or runtime tenant switching
   */
  setActiveLicense(license: AtlasLicense | null): void {
    this.activeLicense = license
  }

  /**
   * Check if a specific addon is enabled under the active license
   */
  isAddonAllowed(slug: string): boolean {
    if (slug === 'base') return true
    const license = this.getLicense()
    return license.allowedAddons.includes(slug)
  }

  /**
   * Find the minimum plan required to unlock an addon
   */
  getRequiredPlanForAddon(slug: string): LicensePlan {
    if (PLAN_DEFAULT_ADDONS.community.includes(slug)) return 'community'
    if (PLAN_DEFAULT_ADDONS.starter.includes(slug)) return 'starter'
    if (PLAN_DEFAULT_ADDONS.pro.includes(slug)) return 'pro'
    if (PLAN_DEFAULT_ADDONS.enterprise.includes(slug)) return 'enterprise'
    return 'custom'
  }

  /**
   * Assert that an addon is accessible under active license, throwing error otherwise
   */
  assertAddonAllowed(slug: string): void {
    if (!this.isAddonAllowed(slug)) {
      const requiredPlan = this.getRequiredPlanForAddon(slug)
      throw new LicenseModuleRestrictedError(slug, requiredPlan)
    }
  }

  /**
   * Assert active user limit is not exceeded
   */
  assertUserLimit(currentUserCount: number): void {
    const license = this.getLicense()
    if (currentUserCount > license.limits.maxUsers) {
      throw new LicenseUserLimitExceededError(currentUserCount, license.limits.maxUsers)
    }
  }

  /**
   * Return remaining days before license expiration (Infinity if perpetual)
   */
  getRemainingDays(): number {
    const license = this.getLicense()
    if (!license.expiresAt) return Number.POSITIVE_INFINITY
    const diff = new Date(license.expiresAt).getTime() - Date.now()
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)))
  }

  /**
   * Check whether the active license has expired
   */
  isExpired(): boolean {
    const license = this.getLicense()
    if (!license.expiresAt) return false
    return Date.now() > new Date(license.expiresAt).getTime()
  }
}

export const licenseManager = new LicenseManager()
export default licenseManager
