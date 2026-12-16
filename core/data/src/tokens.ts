import { Token } from '@atlas/core-kernel'
import type { SqliteDatabaseManager } from './database-manager.ts'
import type { ScopedModelAdapter } from './scoped-model.ts'
import type { TransactionManager } from './unit-of-work.ts'

export const DataTokens = {
  Database: new Token<SqliteDatabaseManager>('data.database'),
  Transactions: new Token<TransactionManager>('data.transactions'),
  Models: new Token<ScopedModelAdapter>('data.models'),
} as const
