import type { Policy } from './policy.ts'

export class PolicyRegistry {
  private static instance: PolicyRegistry
  private policies = new Map<string, Policy>()

  static getInstance(): PolicyRegistry {
    if (!PolicyRegistry.instance) {
      PolicyRegistry.instance = new PolicyRegistry()
    }
    return PolicyRegistry.instance
  }

  /**
   * Register a policy for a specific resource key (e.g. 'sales.order', 'stock.transfer')
   */
  register(resourceKey: string, policy: Policy): void {
    this.policies.set(resourceKey.toLowerCase(), policy)
  }

  /**
   * Get the registered policy for a resource key
   */
  get(resourceKey: string): Policy | undefined {
    return this.policies.get(resourceKey.toLowerCase())
  }

  /**
   * Check if a policy exists for a resource key
   */
  has(resourceKey: string): boolean {
    return this.policies.has(resourceKey.toLowerCase())
  }

  /**
   * Clear all registered policies (useful in test teardown)
   */
  clear(): void {
    this.policies.clear()
  }
}

export const policyRegistry = PolicyRegistry.getInstance()
