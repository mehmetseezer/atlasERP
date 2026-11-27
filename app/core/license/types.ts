/**
 * Atlas Commercial Licensing System — Type Definitions
 *
 * Defines the core types, plans, limits, and signature contracts
 * for B2B SaaS and Enterprise on-premise license management.
 */

export type LicensePlan = 'community' | 'starter' | 'pro' | 'enterprise' | 'custom'

export interface LicenseLimits {
  /** Maximum active users permitted */
  maxUsers: number

  /** Maximum companies / branches permitted */
  maxCompanies: number

  /** Optional monthly document / invoice quota (null = unlimited) */
  maxInvoicesPerMonth?: number | null
}

export interface AtlasLicensePayload {
  /** Unique tenant/customer UUID */
  tenantId: string

  /** Organization or company legal title */
  customerName: string

  /** Subscribed plan edition */
  plan: LicensePlan

  /** Explicit list of enabled addon slugs */
  allowedAddons: string[]

  /** Concurrency and volume limits */
  limits: LicenseLimits

  /** ISO-8601 timestamp when license was generated */
  issuedAt: string

  /** ISO-8601 timestamp when license expires (null = perpetual / lifetime) */
  expiresAt: string | null

  /** Arbitrary metadata (custom modules, SLA level, support tier) */
  meta?: Record<string, any>
}

export interface AtlasLicense extends AtlasLicensePayload {
  /** Cryptographic HMAC-SHA256 signature of canonical payload */
  signature: string
}

/**
 * Default addon distribution across subscription tiers
 */
export const PLAN_DEFAULT_ADDONS: Record<LicensePlan, string[]> = {
  community: ['base', 'contacts', 'product', 'discuss', 'sales', 'invoicing'],
  starter: [
    'base',
    'contacts',
    'product',
    'discuss',
    'sales',
    'invoicing',
    'purchase',
    'crm',
    'helpdesk',
    'portal',
  ],
  pro: [
    'base',
    'contacts',
    'product',
    'discuss',
    'sales',
    'invoicing',
    'purchase',
    'crm',
    'helpdesk',
    'portal',
    'stock',
    'pos',
    'project',
    'hr',
  ],
  enterprise: [
    'base',
    'contacts',
    'product',
    'discuss',
    'sales',
    'invoicing',
    'purchase',
    'crm',
    'helpdesk',
    'portal',
    'stock',
    'pos',
    'project',
    'hr',
    'mrp',
    'quality',
  ],
  custom: [],
}

/**
 * Plan hierarchy rank for upgrade comparisons
 */
export const PLAN_TIER_RANK: Record<LicensePlan, number> = {
  community: 1,
  starter: 2,
  pro: 3,
  enterprise: 4,
  custom: 99,
}
