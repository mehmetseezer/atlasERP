/**
 * Satış tahminleri: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/forecast.ts içindedir.
 */
import { __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type ForecastLineDto, type ForecastLineInput } from '../contracts/index.ts'

import { QTY, isDecimal, parse } from '../domain/decimal.ts'

export type ForecastLineRow = {
  id: string
  company_id: string
  forecast_id: string
  sequence: number
  period: string
  qty: string
}

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

function toForecastLine(r: ForecastLineRow): ForecastLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    period: r.period,
    qty: r.qty,
  }
  return line
}

export const findForecastLines = async (table: ScopedTable<ForecastLineRow>, forecastId: string): Promise<ForecastLineDto[]> =>
  (await table.find({ forecast_id: forecastId }, { orderBy: [['sequence', 'asc']] })).map(toForecastLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readForecastLines(input: unknown, r: InputReader): ForecastLineInput[] {
  const raw = (input as { lines?: unknown } | null | undefined)?.lines
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: __('satır listesi olmalı') })
    return []
  }
  if (raw.length > MAX_LINES) {
    r.issues.push({ path: 'lines', message: __('en çok {MAX_LINES} satır olabilir', { MAX_LINES }) })
    return []
  }
  return raw.map((item: unknown, i) => {
    const line = new InputReader(item)
    const value = readForecastLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readForecastLine(r: InputReader): ForecastLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const period = r.text('period', { required: true, max: 7, pattern: /^\d{4}-(0[1-9]|1[0-2])$/, patternMessage: __('YYYY-AA biçiminde ay (ör. 2027-03)') }) ?? ''
  const qty = r.text('qty', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) < 0n)) r.issues.push({ path: 'qty', message: __('eksi olamaz, en çok 3 ondalık') })
  return {
    ...(id ? { id } : {}),
    period,
    qty: qty as string,
  }
}

const columnsOf = (input: ForecastLineInput) => ({
  period: input.period,
  qty: input.qty,
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveForecastLines(
  table: ScopedTable<ForecastLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  forecastId: string,
  input: readonly ForecastLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ forecast_id: forecastId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, forecast_id: forecastId, ...values })
  }
  for (const id of old) await table.delete({ id })
}
