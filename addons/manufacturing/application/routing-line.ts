/**
 * Rotalar: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/routing.ts içindedir.
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type RoutingLineDto, type RoutingLineInput } from '../contracts/index.ts'

export type RoutingLineRow = {
  id: string
  company_id: string
  routing_id: string
  sequence: number
  name: string
  workcenter_id: string
  setup_minutes: string
  run_minutes: string
  quality_check: number
  service_variant_id: string | null
}

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

function toRoutingLine(r: RoutingLineRow): RoutingLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    name: r.name,
    workcenterId: r.workcenter_id,
    setupMinutes: r.setup_minutes,
    runMinutes: r.run_minutes,
    qualityCheck: r.quality_check === 1,
    serviceVariantId: r.service_variant_id,
  }
  return line
}

export const findRoutingLines = async (table: ScopedTable<RoutingLineRow>, routingId: string): Promise<RoutingLineDto[]> =>
  (await table.find({ routing_id: routingId }, { orderBy: [['sequence', 'asc']] })).map(toRoutingLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readRoutingLines(input: unknown, r: InputReader): RoutingLineInput[] {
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
    const value = readRoutingLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readRoutingLine(r: InputReader): RoutingLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const workcenterId = r.text('workcenterId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const setupMinutes = r.text('setupMinutes', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const runMinutes = r.text('runMinutes', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  if (Number(setupMinutes) < 0) r.issues.push({ path: 'setupMinutes', message: __('eksi olamaz') })
  if (Number(runMinutes) < 0) r.issues.push({ path: 'runMinutes', message: __('eksi olamaz') })
  const qualityCheck = r.bool('qualityCheck') ?? false
  const serviceVariantId = r.text('serviceVariantId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  return {
    ...(id ? { id } : {}),
    name,
    workcenterId: workcenterId as string,
    setupMinutes: setupMinutes as string,
    runMinutes: runMinutes as string,
    qualityCheck,
    ...(serviceVariantId !== undefined ? { serviceVariantId } : {}),
  }
}

const columnsOf = (input: RoutingLineInput) => ({
  name: input.name,
  workcenter_id: input.workcenterId,
  setup_minutes: input.setupMinutes,
  run_minutes: input.runMinutes,
  quality_check: input.qualityCheck ? 1 : 0,
  service_variant_id: input.serviceVariantId ?? null,
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveRoutingLines(
  table: ScopedTable<RoutingLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  routingId: string,
  input: readonly RoutingLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ routing_id: routingId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, routing_id: routingId, ...values })
  }
  for (const id of old) await table.delete({ id })
}

/** Satırdaki bağlı kaydı kimliğiyle bulur (infrastructure/adapters/routing-line-refs.ts). */
export interface RoutingLineRefs {
  workcenterId(id: string): Promise<unknown>
  serviceVariantId(id: string): Promise<unknown>
}

/** Satırlardaki bağlantılar var olan kayıtları göstermeli; kayıtlı satırda yalnızca değişen bağlantı denetlenir. */
export async function assertRoutingLineRefs(
  refs: RoutingLineRefs,
  input: readonly RoutingLineInput[],
  before: readonly RoutingLineRow[] = []
): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  const known = new Map<string, boolean>()
  for (const [i, line] of input.entries()) {
    const old = line.id ? before.find((r) => r.id === line.id) : undefined
    const links = [
      { field: 'workcenterId', value: line.workcenterId, old: old?.workcenter_id, find: refs.workcenterId },
      { field: 'serviceVariantId', value: line.serviceVariantId, old: old?.service_variant_id, find: refs.serviceVariantId },
    ]
    for (const { field, value, old: saved, find } of links) {
      if (!value || value === saved) continue
      const key = `${field}:${value}`
      if (!known.has(key)) {
        const found = await find(value).catch((error: unknown) => {
          if (error instanceof NotFoundError) return undefined
          throw error
        })
        known.set(key, !!found)
      }
      if (!known.get(key)) issues.push({ path: `lines.${i}.${field}`, message: __('kayıt bulunamadı') })
    }
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}
