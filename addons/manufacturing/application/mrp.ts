/** İhtiyaç planlaması çalıştırması (iş kuralı 8): veriyi toplar, planı hesaplar, önerileri ve ihtiyaç satırlarını yazar. */
import { sourceText, translated } from '@atlas/kernel'
import { defineJob, localDate, type CommandHandlerRegistration, type HandlerContext, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { RunMrp, RunNightlyMrp, type MrpDemandRefDto, type MrpRunDto, type MrpSuggestionKind, type MrpWarningDto } from '../contracts/index.ts'
import { QTY, format } from '../domain/decimal.ts'
import { delayOf, fromDay, plan, toDay, type DemandNode, type ItemPlan, type Peg, type SupplyNode } from '../domain/mrp.ts'
import { WORK_ORDER, loadPlanning } from './mrp-data.ts'
import { toRun, type DemandRefs, type MrpRunRow, type MrpSuggestionRow } from './mrp-rows.ts'
import type { ProductionDeps } from './ports.ts'
import { loadSettings } from './settings.ts'

const RUN = { permission: 'manufacturing.mrp.run' } as const
export const RUN_RESOURCE = 'manufacturing.mrp-run'
export const MrpRunSequence = translated({ code: RUN_RESOURCE, pattern: 'MRP-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'İhtiyaç planlaması' } as const)
const MAX_WARNINGS = 200
const MAX_REFS = 50

const refOf = (d: DemandNode, amount: bigint): MrpDemandRefDto => ({ kind: d.kind, ...d.ref, date: fromDay(d.date), qty: format(amount, QTY) })

/** Önerinin doğrudan talepleri ve üst önerilerden izlenen asıl talepler */
function tracer(plans: readonly ItemPlan[]) {
  const bySupply = new Map<SupplyNode, Peg[]>()
  const orders = new Map<string, SupplyNode>()
  for (const p of plans) {
    for (const o of p.orders) orders.set(o.ref.id, o)
    for (const peg of p.demands.flatMap((d) => d.pegs)) {
      const list = bySupply.get(peg.supply)
      if (list) list.push(peg)
      else bySupply.set(peg.supply, [peg])
    }
  }
  const rootsOf = new Map<SupplyNode, Map<string, MrpDemandRefDto>>()
  const roots = (s: SupplyNode): Map<string, MrpDemandRefDto> => {
    const known = rootsOf.get(s)
    if (known) return known
    const out = new Map<string, MrpDemandRefDto>()
    rootsOf.set(s, out)
    for (const { demand } of bySupply.get(s) ?? []) {
      const parent = demand.kind === 'planned' ? orders.get(demand.ref.id) : undefined
      const found: Iterable<[string, MrpDemandRefDto]> = parent ? roots(parent) : [[`${demand.kind}|${demand.ref.type}|${demand.ref.id}|${demand.ref.no}|${demand.date}`, refOf(demand, demand.qty)]]
      for (const [key, ref] of found) if (out.size < MAX_REFS) out.set(key, ref)
    }
    return out
  }
  return (s: SupplyNode): DemandRefs => ({
    demands: (bySupply.get(s) ?? []).slice(0, MAX_REFS).map((p) => refOf(p.demand, p.qty)),
    roots: [...roots(s).values()].sort((a, b) => a.date.localeCompare(b.date)),
  })
}

/** Aynı önerinin sonraki çalıştırmada tanınması: tarihler her gün kayabildiği için katılmaz. */
const signatureOf = (kind: MrpSuggestionKind, p: ItemPlan, qty: string, orderId: string, refs: DemandRefs) =>
  [kind, p.variantId, p.warehouseId, qty, orderId, ...refs.roots.map((r) => `${r.kind}:${r.id}:${r.no}`).sort()].join('|')

async function run(deps: ProductionDeps, ctx: HandlerContext, trigger: 'manual' | 'nightly'): Promise<MrpRunRow> {
  const { t } = deps
  // Eş zamanlı iki çalıştırma sıraya girer.
  const previous = await t.mrpRuns.lockForUpdate({ status: 'current' })
  const settings = await loadSettings(t.settings)
  const plannedOn = localDate(ctx.now())
  const today = toDay(plannedOn)
  const input = await loadPlanning(deps, settings, today)
  const plans = await plan(
    input.items,
    {
      today,
      horizon: today + settings.mrpHorizonDays,
      freezeDays: settings.mrpFreezeDays,
      lateSupplyDays: settings.mrpLateSupplyDays,
      advanceMargin: settings.mrpAdvanceMargin,
      postponeMargin: settings.mrpPostponeMargin,
      actions: settings.mrpActions,
    },
    { ...input.ports, newId: () => ctx.newId() }
  )

  const ignored = new Set((await t.mrpSuggestions.find({ status: 'ignored' })).map((s) => s.signature))
  await t.mrpSuggestions.delete({ status: 'new' })
  await t.mrpSuggestions.delete({ status: 'ignored' })
  if (previous) {
    await t.mrpRequirements.delete({ run_id: previous.id })
    await t.mrpRuns.update({ id: previous.id }, { status: 'superseded' })
  }

  const now = ctx.now().toISOString()
  const runId = ctx.newId()
  const number = await ctx.sequences.next(MrpRunSequence.code)
  const refsOf = tracer(plans)
  const suggestions: MrpSuggestionRow[] = []
  const suggest = (p: ItemPlan, kind: MrpSuggestionKind, supply: SupplyNode, over: Pick<MrpSuggestionRow, 'id' | 'qty' | 'needed_date' | 'start_date' | 'due_date' | 'delay_days'> & Partial<MrpSuggestionRow>) => {
    const refs = refsOf(supply)
    const signature = signatureOf(kind, p, over.qty, over.order_id ?? '', refs)
    suggestions.push({
      company_id: ctx.companyId!,
      run_id: runId,
      run_no: number,
      kind,
      variant_id: p.variantId,
      warehouse_id: p.warehouseId,
      level: p.level,
      order_type: '',
      order_id: '',
      order_no: '',
      order_date: '',
      order_qty: '',
      demand_refs: JSON.stringify(refs),
      signature,
      status: ignored.has(signature) ? 'ignored' : 'new',
      result_type: '',
      result_id: '',
      result_no: '',
      decided_by: null,
      decided_at: null,
      version: 1,
      created_at: now,
      updated_at: now,
      ...over,
    })
  }

  const warnings: MrpWarningDto[] = []
  let sequence = 0
  let lateCount = 0
  const requirements: Array<Parameters<typeof t.mrpRequirements.insert>[0]> = []
  for (const p of plans) {
    for (const o of p.orders)
      suggest(p, o.orderKind, o, {
        id: o.ref.id,
        qty: format(o.qty, QTY),
        needed_date: fromDay(o.needed),
        start_date: fromDay(o.start),
        due_date: fromDay(o.date),
        delay_days: Math.max(0, o.date - o.needed),
      })
    for (const a of p.actions) {
      const { open, ref } = a.supply
      if (!open || (a.kind === 'decrease' && ref.type === WORK_ORDER && !input.plannedOrders.has(ref.id))) continue
      const [from, start] = [open.date, open.start ?? open.date]
      const due = a.kind === 'advance' || a.kind === 'postpone' ? a.date : from
      suggest(p, a.kind, a.supply, {
        id: ctx.newId(),
        qty: format(a.kind === 'cancel' ? open.qty : a.qty, QTY),
        needed_date: fromDay(due),
        start_date: fromDay(Math.min(due, Math.max(today, start + due - from))),
        due_date: fromDay(due),
        delay_days: 0,
        order_type: ref.type,
        order_id: ref.id,
        order_no: ref.no,
        order_date: fromDay(from),
        order_qty: format(open.qty, QTY),
      })
    }
    const at = { variantId: p.variantId, warehouseId: p.warehouseId }
    const row = (qty: bigint, d: DemandNode | undefined, s: SupplyNode | undefined) =>
      requirements.push({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        run_id: runId,
        sequence: sequence++,
        variant_id: p.variantId,
        warehouse_id: p.warehouseId,
        demand_kind: d?.kind ?? '',
        demand_type: d?.ref.type ?? '',
        demand_id: d?.ref.id ?? '',
        demand_no: d?.ref.no ?? '',
        demand_date: d ? fromDay(d.date) : '',
        supply_kind: s?.kind ?? '',
        supply_type: s?.ref.type ?? '',
        supply_id: s?.ref.id ?? '',
        supply_no: s?.ref.no ?? '',
        supply_date: s ? fromDay(s.date) : '',
        qty: format(qty, QTY),
        delay_days: d && s ? Math.max(0, s.date - d.day) : 0,
      })
    for (const d of p.demands) {
      for (const peg of d.pegs) row(peg.qty, d, peg.supply)
      if (d.uncovered > 0n) {
        row(d.uncovered, d, undefined)
        warnings.push({ kind: input.blocked.get(`${p.variantId}|${p.warehouseId}`) ?? 'manual', ...at, no: d.ref.no, qty: format(d.uncovered, QTY), date: fromDay(d.date), ready: '' })
      } else if (d.kind === 'sales' && delayOf(d) > 0) {
        lateCount++
        warnings.push({ kind: 'late', ...at, no: d.ref.no, qty: format(d.qty, QTY), date: fromDay(d.date), ready: fromDay(d.ready!) })
      }
    }
    for (const s of [...p.supplies, ...p.orders]) {
      if (s.left > 0n) row(s.left, undefined, s)
      if (s.open && s.kind !== 'on_hand' && !s.open.undated && s.open.date < today) warnings.push({ kind: 'overdue', ...at, no: s.ref.no, qty: format(s.qty, QTY), date: fromDay(s.open.date), ready: '' })
    }
  }

  const count = (...kinds: string[]) => suggestions.filter((s) => kinds.includes(s.kind)).length
  const row: MrpRunRow = {
    id: runId,
    company_id: ctx.companyId!,
    number,
    trigger_kind: trigger,
    status: 'current',
    run_at: now,
    planned_on: plannedOn,
    horizon_days: settings.mrpHorizonDays,
    freeze_days: settings.mrpFreezeDays,
    item_count: plans.length,
    produce_count: count('produce'),
    buy_count: count('buy'),
    action_count: count('advance', 'postpone', 'decrease', 'cancel'),
    late_count: lateCount,
    warnings: JSON.stringify(warnings.slice(0, MAX_WARNINGS)),
    warning_count: warnings.length,
    user_id: ctx.principal?.userId ?? null,
  }
  await t.mrpRuns.insert(row)
  for (const s of suggestions) await t.mrpSuggestions.insert(s)
  for (const r of requirements) await t.mrpRequirements.insert(r)
  ctx.audit.resource(RUN_RESOURCE, runId)
  return row
}

export function mrpRunCommandHandlers(deps: ProductionDeps) {
  const manual: CommandHandlerRegistration<Record<string, never>, MrpRunDto> = {
    command: RunMrp,
    access: RUN,
    validate: () => ({}),
    handle: async (_input, ctx) => toRun(await run(deps, ctx, 'manual')),
  }
  const nightly: CommandHandlerRegistration<Record<string, never>, { readonly ran: boolean }> = {
    command: RunNightlyMrp,
    access: RUN,
    validate: () => ({}),
    async handle(_input, ctx) {
      if (!(await loadSettings(deps.t.settings)).mrpNightly) return { ran: false }
      const [last] = await deps.t.mrpRuns.find({ trigger_kind: 'manual' }, { orderBy: [['run_at', 'desc']], limit: 1 })
      const done = await run(deps, ctx, 'nightly')
      const total = done.produce_count + done.buy_count + done.action_count
      // Planlamacı, planı en son elle çalıştıran kullanıcıdır.
      if (last?.user_id && total + done.late_count > 0)
        await ctx.notifications.notify([last.user_id], {
          kind: 'manufacturing.mrp-done',
          title: sourceText('İhtiyaç planlaması tamamlandı: {total} öneri', { total }),
          body: sourceText('{produce_count} üretim, {buy_count} satın alma, {action_count} değişiklik önerisi; {late_count} sipariş gecikiyor.', { produce_count: done.produce_count, buy_count: done.buy_count, action_count: done.action_count, late_count: done.late_count }),
          link: '/manufacturing/mrp-suggestions',
          resource: { type: RUN_RESOURCE, id: done.id },
        })
      return { ran: true }
    },
  }
  return [manual, nightly]
}

const NightlyMrpJob = defineJob<void>('manufacturing.nightly-mrp')

/** Her gece şirket başına; ayarda kapalıysa bir şey yapmaz. */
export const mrpJobs = (cron: string): { readonly job: JobRegistration<void>; readonly schedule: ScheduleRegistration } => ({
  job: {
    job: NightlyMrpJob,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(RunNightlyMrp, {})
    },
  },
  schedule: { name: 'manufacturing.nightly-mrp', job: NightlyMrpJob, cron },
})
