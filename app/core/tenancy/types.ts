/**
 * Atlas Commercial Multi-Tenancy System — Type Definitions
 *
 * Provides contracts and interfaces for tenant lifecycle, resolution,
 * isolation, and multi-tenant context management.
 */

import type { LicensePlan } from '../license/types.ts'

export type TenantStatus = 'active' | 'trial' | 'suspended' | 'cancelled'

export type TenantResolutionStrategy =
  | 'header'
  | 'subdomain'
  | 'custom_domain'
  | 'query'
  | 'default'

export interface TenantSettings {
  logoUrl?: string
  brandColor?: string
  defaultLocale?: string
  defaultTimezone?: string
  allowedFeatures?: string[]
  meta?: Record<string, any>
}

export interface CreateTenantDto {
  name: string
  slug: string
  customDomain?: string | null
  plan?: LicensePlan
  status?: TenantStatus
  maxUsers?: number
  maxCompanies?: number
  trialDays?: number | null
  databaseName?: string | null
  schemaName?: string | null
  subscriptionId?: string | null
  settings?: TenantSettings
}

export interface ResolvedTenantContext {
  tenant: any // Tenant model instance
  strategy: TenantResolutionStrategy
  resolvedIdentifier: string
}

