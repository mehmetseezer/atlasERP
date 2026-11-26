import type { HttpContext } from '@adonisjs/core/http'

export interface ExportColumn<T> {
  header: string
  value: (row: T) => unknown
}

const UTF8_BOM = '\uFEFF'
const FORMULA_INJECTION_REGEX = /^[=+\-@\t\r]/
const PURE_NUMBER_REGEX = /^-?\d+(\.\d+)?$/

/**
 * Neutralize CSV/Excel formula injection (CWE-1236) while preserving legitimate negative numbers,
 * and apply RFC 4180 quoting for the configured delimiter.
 */
export function sanitizeCsvCell(raw: unknown, delimiter: string = ';'): string {
  if (raw === null || raw === undefined) {
    return ''
  }

  let str: string
  if (typeof raw === 'boolean') {
    str = raw ? 'Evet' : 'Hayır'
  } else if (raw instanceof Date) {
    str = raw.toISOString()
  } else {
    str = String(raw)
  }

  // Neutralize spreadsheet formula payloads (=, +, -, @, tab, CR) unless it is a pure numeric value
  if (FORMULA_INJECTION_REGEX.test(str) && !PURE_NUMBER_REGEX.test(str.trim())) {
    str = `'${str}`
  }

  const needsQuotes =
    str.includes(delimiter) || str.includes('"') || str.includes('\n') || str.includes('\r')
  if (needsQuotes) {
    return `"${str.replaceAll('"', '""')}"`
  }

  return str
}

/**
 * Build a UTF-8 BOM CSV string compatible with Turkish/European Microsoft Excel.
 */
export function buildCsv<T>(
  columns: readonly ExportColumn<T>[],
  rows: readonly T[],
  delimiter: string = ';'
): string {
  const headerLine = columns.map((col) => sanitizeCsvCell(col.header, delimiter)).join(delimiter)
  const dataLines = rows.map((row) =>
    columns.map((col) => sanitizeCsvCell(col.value(row), delimiter)).join(delimiter)
  )

  return `${UTF8_BOM}${[headerLine, ...dataLines].join('\r\n')}\r\n`
}

/**
 * Send a downloadable CSV/Excel response with safe headers and dated filename.
 */
export function sendCsvExport<T>(
  response: HttpContext['response'],
  baseFilename: string,
  columns: readonly ExportColumn<T>[],
  rows: readonly T[]
) {
  const dateStamp = new Date().toISOString().split('T')[0]
  const safeBase = baseFilename.replace(/[^a-zA-Z0-9_-]/g, '_')
  const filename = `${safeBase}_${dateStamp}.csv`
  const csv = buildCsv(columns, rows)

  return response
    .header('Content-Type', 'text/csv; charset=utf-8')
    .header('Content-Disposition', `attachment; filename="${filename}"`)
    .header('Cache-Control', 'no-store')
    .send(csv)
}

/**
 * Build an export URL preserving all active filter/search query parameters (omitting page/perPage).
 */
export function buildExportUrl(
  baseUrl: string,
  qs: Record<string, unknown> | undefined,
  format: 'csv' = 'csv'
): string {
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
