import type { HttpContext } from '@adonisjs/core/http'
import type { ModelQueryBuilderContract, LucidModel } from '@adonisjs/lucid/types/model'

export interface PaginationParams {
  page: number
  limit: number
  offset: number
}

/**
 * Extract standardized pagination parameters from request
 */
export function getPaginationParams(
  request: HttpContext['request'],
  defaultLimit: number = 25
): PaginationParams {
  const page = Math.max(1, Number(request.input('page', 1)) || 1)
  const limit = Math.min(
    100,
    Math.max(1, Number(request.input('limit', defaultLimit)) || defaultLimit)
  )
  const offset = (page - 1) * limit

  return { page, limit, offset }
}

/**
 * Apply case-insensitive multi-field search to a Lucid query builder
 */
export function applySearch<Model extends LucidModel>(
  query: ModelQueryBuilderContract<Model>,
  searchTerm: string,
  fields: string[]
): ModelQueryBuilderContract<Model> {
  if (!searchTerm || !searchTerm.trim() || !fields.length) return query

  const term = `%${searchTerm.trim()}%`
  return query.where((builder) => {
    fields.forEach((field, index) => {
      if (index === 0) {
        builder.whereILike(field, term)
      } else {
        builder.orWhereILike(field, term)
      }
    })
  })
}

/**
 * Standardized flash notification helper
 */
export function notify(
  session: HttpContext['session'],
  type: 'success' | 'error' | 'warning' | 'info',
  message: string
) {
  session.flash(type, message)
}
