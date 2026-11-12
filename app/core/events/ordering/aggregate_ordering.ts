import type { DomainEvent } from '../contracts/domain_event.ts'

export class AggregateOrderingGuard {
  private aggregateVersions: Map<string, number> = new Map()

  private makeKey(aggregateType: string, aggregateId: number): string {
    return `${aggregateType}:${aggregateId}`
  }

  /**
   * Validate that the incoming event version is strictly newer than the last processed version
   */
  isSequential(event: DomainEvent): boolean {
    const key = this.makeKey(event.aggregateType, event.aggregateId)
    const lastVersion = this.aggregateVersions.get(key) || 0

    if (event.aggregateVersion <= lastVersion) {
      return false
    }

    this.aggregateVersions.set(key, event.aggregateVersion)
    return true
  }

  /**
   * Reset internal memory for tests
   */
  reset(): void {
    this.aggregateVersions.clear()
  }
}

export const aggregateOrderingGuard = new AggregateOrderingGuard()
