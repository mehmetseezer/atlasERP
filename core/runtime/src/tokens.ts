import { Token } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import type { MessageBus } from './message-bus.ts'
import type { ModuleRuntime } from './module-runtime.ts'
import type { PresentationRegistry } from './presentation.ts'

export const RuntimeTokens = {
  Bus: new Token<MessageBus>('runtime.bus'),
  CommandBus: new Token<CommandBus>('runtime.command-bus'),
  QueryBus: new Token<QueryBus>('runtime.query-bus'),
  Modules: new Token<ModuleRuntime>('runtime.modules'),
  Presentation: new Token<PresentationRegistry>('runtime.presentation'),
} as const
