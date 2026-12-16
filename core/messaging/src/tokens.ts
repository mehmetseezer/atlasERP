import { Token } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import type { MessageBus } from './message-bus.ts'
import type { EventRegistry } from './event-registry.ts'
import type { OutboxStore } from './outbox-store.ts'
import type { OutboxDispatcher } from './dispatcher.ts'

export const MessagingTokens = {
  Bus: new Token<MessageBus>('messaging.bus'),
  CommandBus: new Token<CommandBus>('messaging.command-bus'),
  QueryBus: new Token<QueryBus>('messaging.query-bus'),
  Events: new Token<EventRegistry>('messaging.events'),
  Outbox: new Token<OutboxStore>('messaging.outbox'),
  Dispatcher: new Token<OutboxDispatcher>('messaging.dispatcher'),
} as const
