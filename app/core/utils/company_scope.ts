import type { ModelQueryBuilderContract, LucidModel } from '@adonisjs/lucid/types/model'

/**
 * Apply multi-company isolation filter to a Lucid query builder.
 * Throws if companyId is invalid when strict mode is enabled.
 */
export function applyCompanyScope<Model extends LucidModel>(
  query: ModelQueryBuilderContract<Model>,
  companyId: number | null | undefined,
  options: { includeShared?: boolean; strict?: boolean } = {}
): ModelQueryBuilderContract<Model> {
  if (!companyId || !Number.isFinite(companyId) || companyId <= 0) {
    if (options.strict) {
      throw new Error('Company context is required for this query.')
    }
    return query
  }

  if (options.includeShared) {
    return query.where((builder) => {
      builder.where('company_id', companyId).orWhereNull('company_id')
    })
  }

  return query.where('company_id', companyId)
}
