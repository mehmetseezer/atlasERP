import type { Clock, IdGenerator } from '@atlas/kernel'
import { Token } from './container.ts'
import type { ExecutionContext } from './execution-context.ts'
import type { Logger } from './logger.ts'

/** Foundation servislerinin DI token'ları. */
export const FoundationTokens = {
  Clock: new Token<Clock>('foundation.clock'),
  Ids: new Token<IdGenerator>('foundation.ids'),
  Logger: new Token<Logger>('foundation.logger'),
  ExecutionContext: new Token<ExecutionContext>('foundation.execution-context'),
} as const
