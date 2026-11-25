/**
 * Atlas ERP — Execution & Company Context
 *
 * Represents the contextual boundary for any business operation,
 * whether initiated from an HTTP Request, Background Job, or CLI Command.
 */

export interface ExecutionContext {
  userId?: number
  companyId?: number | null
  isBackgroundJob?: boolean
  isSystemOperation?: boolean
  metadata?: Record<string, unknown>
}

export class ContextFactory {
  /**
   * Create an explicit ExecutionContext for background tasks/jobs.
   * Eliminates implicit fallbacks.
   */
  static createJobContext(
    companyId: number,
    userId?: number,
    metadata?: Record<string, unknown>
  ): ExecutionContext {
    return {
      companyId,
      userId,
      isBackgroundJob: true,
      metadata: metadata || {},
    }
  }

  /**
   * Create a system operation context (e.g. migrations or background seeds).
   */
  static createSystemContext(metadata?: Record<string, unknown>): ExecutionContext {
    return {
      isSystemOperation: true,
      metadata: metadata || {},
    }
  }
}
