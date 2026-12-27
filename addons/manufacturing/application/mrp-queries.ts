/** İhtiyaç planlaması ekranlarının sorguları: çalıştırmalar, öneriler ve ürünün ihtiyaç profili. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, pageInput, readPageRequest, tablePage, type PageRequest, type PageResult, type QueryHandlerRegistration, type TableFilter } from '@atlas/sdk'
import {
  CountMrpSuggestions,
  GetMrpProfile,
  GetMrpRun,
  GetMrpSuggestion,
  ListMrpItems,
  PageMrpRuns,
  PageMrpSuggestions,
  type MrpProfileDto,
  type MrpRunDto,
  type MrpSuggestionDto,
  type MrpSuggestionFilter,
  type MrpSuggestionGroup,
} from '../contracts/index.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import { toRequirement, toRun, toSuggestion, type MrpRequirementRow, type MrpSuggestionRow } from './mrp-rows.ts'
import type { ProductionDeps } from './ports.ts'

const READ = { permission: 'manufacturing.mrp.read' } as const

const GROUPS: Readonly<Record<MrpSuggestionGroup, TableFilter<MrpSuggestionRow>>> = {
  planned: { kind: { in: ['produce', 'buy'] } },
  produce: { kind: 'produce' },
  buy: { kind: 'buy' },
  actions: { kind: { notIn: ['produce', 'buy'] } },
  late: { delay_days: { from: 1 } },
}

/**
 * Gün gün öngörülen stok. Emniyet stoğu talebi harcanmaz, bakiyeden düşülmez. Günü geçmiş hareketler bugüne yazılır.
 */
export function profileDays(rows: readonly MrpRequirementRow[], today: string): Pick<MrpProfileDto, 'onHand' | 'safetyStock' | 'days'> {
  let [onHand, safety] = [0n, 0n]
  const days = new Map<string, { incoming: bigint; outgoing: bigint }>()
  const at = (date: string) => {
    const key = date < today ? today : date
    const day = days.get(key) ?? { incoming: 0n, outgoing: 0n }
    days.set(key, day)
    return day
  }
  for (const r of rows) {
    const qty = parse(r.qty, QTY)
    if (r.supply_kind === 'on_hand') onHand += qty
    else if (r.supply_kind) at(r.supply_date).incoming += qty
    if (r.demand_kind === 'safety') safety += qty
    else if (r.demand_kind) at(r.demand_date).outgoing += qty
  }
  let balance = onHand
  return {
    onHand: format(onHand, QTY),
    safetyStock: format(safety, QTY),
    days: [...days]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, d]) => {
        balance += d.incoming - d.outgoing
        return { date, incoming: format(d.incoming, QTY), outgoing: format(d.outgoing, QTY), balance: format(balance, QTY) }
      }),
  }
}

export function mrpQueryHandlers({ t }: ProductionDeps) {
  const runs: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<MrpRunDto>> = {
    query: PageMrpRuns,
    access: READ,
    validate: pageInput,
    async handle({ grid }) {
      const found = await tablePage(t.mrpRuns, { orderBy: [['run_at', 'desc']] }, grid, { number: 'number' })
      return { ...found, rows: found.rows.map(toRun) }
    },
  }
  const run: QueryHandlerRegistration<{ id?: string }, MrpRunDto | null> = {
    query: GetMrpRun,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const id = r.text('id', { pattern: ID })
      r.done()
      return id ? { id } : {}
    },
    async handle({ id }) {
      const row = await t.mrpRuns.findOne(id ? { id } : { status: 'current' })
      if (!row && id) throw new NotFoundError(__('Planlama çalıştırması bulunamadı.'))
      return row ? toRun(row) : null
    },
  }
  const suggestions: QueryHandlerRegistration<MrpSuggestionFilter & { grid: PageRequest }, PageResult<MrpSuggestionDto>> = {
    query: PageMrpSuggestions,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const status = r.text('status', { pattern: /^(new|accepted|ignored)$/ }) as MrpSuggestionFilter['status'] | undefined
      const group = r.text('group', { pattern: /^(planned|produce|buy|actions|late)$/ }) as MrpSuggestionGroup | undefined
      const grid = readPageRequest(r)
      r.done()
      return { grid, ...(status ? { status } : {}), ...(group ? { group } : {}) }
    },
    async handle({ grid, status, group }) {
      const found = await tablePage(
        t.mrpSuggestions,
        { where: { ...(status ? { status } : {}), ...(group ? GROUPS[group] : {}) }, orderBy: status === 'accepted' ? [['decided_at', 'desc']] : [['start_date', 'asc'], ['level', 'asc']] },
        grid,
        { variantId: 'variant_id', warehouseId: 'warehouse_id', orderNo: 'order_no', resultNo: 'result_no' }
      )
      return { ...found, rows: found.rows.map(toSuggestion) }
    },
  }
  const counts: QueryHandlerRegistration<Record<string, never>, Readonly<Record<MrpSuggestionGroup, number>>> = {
    query: CountMrpSuggestions,
    access: READ,
    async handle() {
      const count = (group: MrpSuggestionGroup) => t.mrpSuggestions.total({ where: { status: 'new', ...GROUPS[group] } })
      return { planned: await count('planned'), produce: await count('produce'), buy: await count('buy'), actions: await count('actions'), late: await count('late') }
    },
  }
  const suggestion: QueryHandlerRegistration<{ id: string }, MrpSuggestionDto> = {
    query: GetMrpSuggestion,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }) {
      const row = await t.mrpSuggestions.findOne({ id })
      if (!row) throw new NotFoundError(__('Öneri bulunamadı; planlama yeniden çalıştırılmış olabilir.'))
      return toSuggestion(row)
    },
  }
  const profile: QueryHandlerRegistration<{ variantId: string; warehouseId: string }, MrpProfileDto> = {
    query: GetMrpProfile,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { variantId, warehouseId }
    },
    async handle({ variantId, warehouseId }, ctx) {
      const last = await t.mrpRuns.findOne({ status: 'current' })
      const rows = await t.mrpRequirements.find({ variant_id: variantId, warehouse_id: warehouseId }, { orderBy: [['sequence', 'asc']] })
      return { run: last ? toRun(last) : null, ...profileDays(rows, last?.planned_on ?? localDate(ctx.now())), requirements: rows.map(toRequirement) }
    },
  }
  const items: QueryHandlerRegistration<Record<string, never>, ReadonlyArray<{ variantId: string; warehouseId: string }>> = {
    query: ListMrpItems,
    access: READ,
    async handle() {
      const seen = new Map((await t.mrpRequirements.find()).map((r) => [`${r.variant_id}|${r.warehouse_id}`, { variantId: r.variant_id, warehouseId: r.warehouse_id }]))
      return [...seen.values()]
    },
  }
  return [runs, run, suggestions, counts, suggestion, profile, items]
}
