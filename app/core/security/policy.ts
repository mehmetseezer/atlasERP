import type { ModelQueryBuilderContract, LucidModel, LucidRow } from '@adonisjs/lucid/types/model'
import type User from '../../../addons/base/models/user.ts'
import type { ExecutionContext } from './context.ts'

/**
 * Two-Tier Policy Interface:
 * 1. Record-Level Evaluation (for single-record in-memory verification)
 * 2. Query-Level Scoping (for efficient database-level query filtering / Odoo Record Rule equivalent)
 */
export interface Policy<T = unknown> {
  // ── Record-Level Evaluation ──────────────────────────────────────────────
  canRead?(user: User, record: T, ctx?: ExecutionContext): Promise<boolean> | boolean
  canCreate?(user: User, input: unknown, ctx?: ExecutionContext): Promise<boolean> | boolean
  canUpdate?(user: User, record: T, ctx?: ExecutionContext): Promise<boolean> | boolean
  canDelete?(user: User, record: T, ctx?: ExecutionContext): Promise<boolean> | boolean
  canExecute?(
    user: User,
    action: string,
    record: T,
    ctx?: ExecutionContext
  ): Promise<boolean> | boolean

  // ── Query-Level Scoping (Database Filtering) ─────────────────────────────
  scopeReadQuery?<M extends LucidModel, R extends LucidRow>(
    query: ModelQueryBuilderContract<M, R>,
    user: User,
    ctx?: ExecutionContext
  ): ModelQueryBuilderContract<M, R> | Promise<ModelQueryBuilderContract<M, R>>

  scopeUpdateQuery?<M extends LucidModel, R extends LucidRow>(
    query: ModelQueryBuilderContract<M, R>,
    user: User,
    ctx?: ExecutionContext
  ): ModelQueryBuilderContract<M, R> | Promise<ModelQueryBuilderContract<M, R>>

  scopeDeleteQuery?<M extends LucidModel, R extends LucidRow>(
    query: ModelQueryBuilderContract<M, R>,
    user: User,
    ctx?: ExecutionContext
  ): ModelQueryBuilderContract<M, R> | Promise<ModelQueryBuilderContract<M, R>>
}
