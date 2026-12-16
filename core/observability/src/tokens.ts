import { Token } from '@atlas/kernel'
import type { HealthRegistry } from './health.ts'
import type { Metrics } from './metrics.ts'

export const ObservabilityTokens = {
  Health: new Token<HealthRegistry>('observability.health'),
  Metrics: new Token<Metrics>('observability.metrics'),
} as const
