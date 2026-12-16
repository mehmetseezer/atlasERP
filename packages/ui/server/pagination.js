/**
 * Pagination / export URL helpers used by the pagination partial.
 * Ported verbatim (types stripped) from the legacy app/core/utils/{pagination,export}.ts.
 */

/**
 * Build a pagination link preserving all active filter/search query parameters.
 * @param {string} baseUrl
 * @param {Record<string, unknown> | undefined} qs
 * @param {number} targetPage
 * @param {number} [targetPerPage]
 */
export function buildPaginationUrl(baseUrl, qs, targetPage, targetPerPage) {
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
 * @param {number} currentPage
 * @param {number} lastPage
 * @returns {Array<number | '...'>}
 */
export function getPaginationPages(currentPage, lastPage) {
  const list = []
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

/**
 * Build an export URL preserving all active filter/search query parameters (omitting page/perPage).
 * @param {string} baseUrl
 * @param {Record<string, unknown> | undefined} qs
 * @param {'csv'} [format]
 */
export function buildExportUrl(baseUrl, qs, format = 'csv') {
  const params = new URLSearchParams()
  if (qs) {
    for (const [k, v] of Object.entries(qs)) {
      if (
        k === 'page' ||
        k === 'perPage' ||
        k === 'export' ||
        v === undefined ||
        v === null ||
        v === ''
      ) {
        continue
      }
      params.set(k, String(v))
    }
  }
  params.set('export', format)
  return `${baseUrl}?${params.toString()}`
}
