import type { HttpContext } from '@adonisjs/core/http'
import type { LucidModel, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'

export interface PaginationOptions {
  page: number
  perPage: number
}

export interface PaginationMeta {
  total: number
  perPage: number
  currentPage: number
  lastPage: number
  firstPage: number
  hasNextPage: boolean
  hasPrevPage: boolean
}

export interface PaginatedResult<T> {
  data: T[]
  meta: PaginationMeta
}

const DEFAULT_PER_PAGE = 25
const MAX_PER_PAGE = 100

/**
 * Parse and clamp pagination parameters from an HTTP request or plain query object.
 */
export function parsePagination(
  requestOrInput: HttpContext['request'] | { page?: unknown; limit?: unknown; perPage?: unknown },
  defaultPerPage: number = DEFAULT_PER_PAGE
): PaginationOptions {
  const isHttpRequest = typeof (requestOrInput as HttpContext['request']).input === 'function'

  const rawPage = isHttpRequest
    ? (requestOrInput as HttpContext['request']).input('page', 1)
    : (requestOrInput as { page?: unknown }).page

  const rawPerPage = isHttpRequest
    ? (requestOrInput as HttpContext['request']).input(
        'perPage',
        (requestOrInput as HttpContext['request']).input('limit', defaultPerPage)
      )
    : ((requestOrInput as { perPage?: unknown; limit?: unknown }).perPage ??
      (requestOrInput as { limit?: unknown }).limit ??
      defaultPerPage)

  const parsedPage = Number.parseInt(String(rawPage ?? 1), 10)
  const parsedPerPage = Number.parseInt(String(rawPerPage ?? defaultPerPage), 10)

  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1
  const perPage =
    Number.isFinite(parsedPerPage) && parsedPerPage > 0
      ? Math.min(MAX_PER_PAGE, parsedPerPage)
      : defaultPerPage

  return { page, perPage }
}

/**
 * Execute a standardized paginated Lucid query across any ERP module.
 */
export async function paginateQuery<Model extends LucidModel>(
  query: ModelQueryBuilderContract<Model>,
  options: PaginationOptions
): Promise<PaginatedResult<InstanceType<Model>>> {
  const paginator = await query.paginate(options.page, options.perPage)
  const metaJson = paginator.getMeta()

  return {
    data: paginator.all() as InstanceType<Model>[],
    meta: {
      total: Number(metaJson.total ?? 0),
      perPage: Number(metaJson.perPage ?? options.perPage),
      currentPage: Number(metaJson.currentPage ?? options.page),
      lastPage: Number(metaJson.lastPage ?? 1),
      firstPage: 1,
      hasNextPage: paginator.hasMorePages,
      hasPrevPage: Number(metaJson.currentPage ?? options.page) > 1,
    },
  }
}

/**
 * Build a pagination link preserving all active filter/search query parameters.
 */
export function buildPaginationUrl(
  baseUrl: string,
  qs: Record<string, unknown> | undefined,
  targetPage: number,
  targetPerPage?: number
): string {
  const params = new URLSearchParams()
  if (qs) {
    for (const [k, v] of Object.entries(qs)) {
      if (k === 'page' || k === 'perPage' || v === undefined || v === null || v === '') {
        continue
      }
      params.set(k, String(v))
    }
  }
  params.set('page', String(targetPage))
  if (targetPerPage) {
    params.set('perPage', String(targetPerPage))
  } else if (qs?.perPage) {
    params.set('perPage', String(qs.perPage))
  }
  return `${baseUrl}?${params.toString()}`
}

/**
 * Generate a compact list of page numbers with ellipsis markers for UI rendering.
 */
export function getPaginationPages(currentPage: number, lastPage: number): Array<number | '...'> {
  const list: Array<number | '...'> = []
  if (lastPage <= 7) {
    for (let i = 1; i <= lastPage; i++) {
      list.push(i)
    }
    return list
  }

  list.push(1)
  if (currentPage > 3) list.push('...')

  const from = Math.max(2, currentPage - 1)
  const to = Math.min(lastPage - 1, currentPage + 1)
  for (let i = from; i <= to; i++) {
    list.push(i)
  }

  if (currentPage < lastPage - 2) list.push('...')
  list.push(lastPage)
  return list
}
