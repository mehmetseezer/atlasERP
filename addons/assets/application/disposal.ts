/**
 * Elden çıkarmalar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, Money, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  localDate,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateDisposal,
  DeleteDisposal,
  GetDisposal,
  ListDisposals,
  UpdateDisposal,
  CompleteDisposal,
  DisposedV1,
  DisposalMachine,
  PageDisposals,
  type DisposalStatus,
  type DisposalKind,
  type DisposalDto,
  type DisposalInput,
  CanPostAssetOnDate,
} from '../contracts/index.ts'
import { CURRENCY, periodOf } from '../domain/depreciation.ts'
import type { AssetRow, ScheduleTables } from './rows.ts'
import { groupOf } from './asset-class.ts'
import { accumulatedOf, costOf, postedLines, postLines, sum } from './schedule.ts'
import { recordEvent } from './value-change.ts'

export type DisposalRow = {
  id: string
  company_id: string
  number: string
  asset_id: string
  kind: string
  disposed_on: string
  sale_amount: string | null
  buyer_id: string
  sale_tax_id: string
  invoice_id: string | null
  cost: string | null
  accumulated: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'assets.disposal.read' } as const
const CREATE = { permission: 'assets.disposal.create' } as const
const UPDATE = { permission: 'assets.disposal.update' } as const
const DELETE = { permission: 'assets.disposal.delete' } as const
const RESOURCE = 'assets.disposal'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const DisposalSequence = translated({
  code: RESOURCE,
  pattern: 'EC-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Elden çıkarma',
} as const)
const DECIMAL = /^\d{1,13}([.,]\d{1,2})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toDisposal(r: DisposalRow): DisposalDto {
  return {
    id: r.id,
    number: r.number,
    assetId: r.asset_id,
    kind: r.kind as DisposalKind,
    disposedOn: r.disposed_on,
    saleAmount: r.sale_amount,
    buyerId: r.buyer_id,
    saleTaxId: r.sale_tax_id,
    invoiceId: r.invoice_id,
    cost: r.cost,
    accumulated: r.accumulated,
    notes: r.notes,
    status: r.status as DisposalStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readDisposalInput(r: InputReader): DisposalInput {
  const assetId = r.text('assetId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const kind = r.text('kind', { required: true, pattern: /^(sale|scrap|loss)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const disposedOn = r.text('disposedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const saleAmount = r.text('saleAmount', { max: 20, pattern: DECIMAL, patternMessage: __('eksi olmayan, en çok 2 ondalıklı tutar') })?.replace(',', '.') || undefined
  const buyerId = r.text('buyerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
  const saleTaxId = r.text('saleTaxId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    assetId: assetId as string,
    kind: kind as DisposalKind,
    disposedOn: disposedOn as string,
    ...(saleAmount !== undefined ? { saleAmount } : {}),
    buyerId,
    saleTaxId,
    notes,
  }
}

const columnsOf = (input: DisposalInput) => ({
    asset_id: input.assetId,
    kind: input.kind,
    disposed_on: input.disposedOn,
    sale_amount: input.saleAmount ?? null,
    buyer_id: input.buyerId ?? '',
    sale_tax_id: input.saleTaxId ?? '',
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/disposal-refs.ts). */
export interface DisposalRefs {
  assetId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: DisposalRefs, input: DisposalInput, before?: DisposalRow) {
  const links = [
    { path: 'assetId', value: input.assetId, old: before?.asset_id, find: refs.assetId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Geçmişte görünen alan farkı */
export const disposalChanges = (before: DisposalRow, after: DisposalRow) =>
  auditDiff({ ...toDisposal(before) }, { ...toDisposal(after) }, ['assetId', 'kind', 'disposedOn', 'saleAmount', 'buyerId', 'saleTaxId', 'invoiceId', 'cost', 'accumulated', 'notes', 'status'])

const statusLabel = (id: string) => DisposalMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: DisposalRow) {
  if (row.status !== DisposalMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(DisposalMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

type DisposalTables = ScheduleTables & { readonly disposals: ScopedTable<DisposalRow> }

/** Satış faturası taslağını finansta açar; aynı transaction'dadır (infrastructure/adapters/disposal-invoice.ts). */
export type OpenSaleInvoice = (disposal: DisposalDto, asset: AssetRow) => Promise<string>

/**
 * Kıymeti elden çıkarır (iş kuralı 7): o ay dahil amortismanı kesinleştirir, kalan planı siler, kartı kapatır,
 * satışta fatura taslağı açar.
 */
async function dispose(t: DisposalTables, ctx: HandlerContext, row: DisposalRow, invoice: OpenSaleInvoice) {
  const fail = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])
  const asset = await t.assets.lockForUpdate({ id: row.asset_id })
  if (!asset) throw new NotFoundError(__('Sabit kıymet bulunamadı.'))
  if (asset.status !== 'in_service' && asset.status !== 'fully_depreciated')
    throw fail('assetId', asset.status === 'draft' ? __('taslak kart elden çıkarılamaz') : __('bu kıymet zaten elden çıkarılmış'))
  if (row.disposed_on > localDate(ctx.now())) throw fail('disposedOn', 'gelecek tarih olamaz')
  if (row.disposed_on < asset.in_service_date!) throw fail('disposedOn', __('kullanıma alma tarihinden önce olamaz'))
  const sale = row.kind === 'sale'
  if (sale && (!row.sale_amount || Money.parse(row.sale_amount, CURRENCY).isZero())) throw fail('saleAmount', __('satışta zorunlu'))
  if (sale && !row.buyer_id) throw fail('buyerId', __('satışta zorunlu'))

  await ctx.extensions.require(CanPostAssetOnDate, { date: row.disposed_on })

  const period = periodOf(row.disposed_on)
  const last = (await postedLines(t.depreciationLines, asset.id)).at(-1)
  if (last && last.period > period) throw fail('disposedOn', __('{period} döneminin amortismanı kesinleşmiş; daha önceki aya elden çıkarılamaz', { period: last.period }))
  const planned = await t.depreciationLines.find({ asset_id: asset.id, status: 'planned' }, { orderBy: [['period', 'asc']] })
  const lines = planned.filter((l) => l.period <= period)
  if (lines.length) await postLines(t, ctx, period, { disposal_id: row.id }, row.number, [{ asset, lines, amount: sum(lines) }])
  await t.depreciationLines.delete({ asset_id: asset.id, status: 'planned' })
  await t.assets.updateVersioned({ id: asset.id }, asset.version, { status: 'disposed', updated_at: ctx.now().toISOString() })

  const cost = costOf(asset).toDecimalString()
  const accumulated = accumulatedOf(asset, await postedLines(t.depreciationLines, asset.id)).toDecimalString()
  const surplus = (await t.events.find({ asset_id: asset.id, type: 'revaluation' })).reduce(
    (s, e) => s.add(Money.parse(e.cost_delta!, CURRENCY)).subtract(Money.parse(e.accumulated_delta!, CURRENCY)),
    Money.zero(CURRENCY)
  )
  await recordEvent(t, ctx, asset, { type: 'disposal', happened_on: row.disposed_on, source_id: row.id, source_no: row.number })
  const assetClass = (await t.classes.findOne({ id: asset.class_id }))!
  const invoiceId = sale ? await invoice(toDisposal(row), asset) : null
  ctx.publish(
    DisposedV1,
    {
      disposalId: row.id,
      number: row.number,
      assetId: asset.id,
      classId: asset.class_id,
      kind: row.kind,
      date: row.disposed_on,
      cost,
      accumulated,
      saleAmount: sale ? Money.parse(row.sale_amount!, CURRENCY).toDecimalString() : '0.00',
      ...(asset.cost_center ? { costCenter: asset.cost_center } : {}),
      accountGroup: groupOf(assetClass),
      ...(surplus.isZero() ? {} : { revaluationSurplus: surplus.toDecimalString() }),
    },
    { aggregateId: asset.id }
  )
  return { cost, accumulated, invoice_id: invoiceId }
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: DisposalTables,
  invoice: OpenSaleInvoice,
  command: CommandHandlerRegistration<{ id: string; version: number }, DisposalDto>['command'],
  id: (typeof DisposalMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, DisposalDto> {
  const table = t.disposals
  const step = DisposalMachine.transitions.find((x) => x.id === id)!
  return {
    command: command,
    access: { permission: `assets.disposal.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Elden çıkarma bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const result = await dispose(t, ctx, before, invoice)
      const patch = { status: step.to, ...result, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: DisposalRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, disposalChanges(before, after))
      return toDisposal(after)
    },
  }
}

export function disposalQueryHandlers(table: ScopedTable<DisposalRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, DisposalDto[]> = {
    query: ListDisposals,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toDisposal)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<DisposalDto>> = {
    query: PageDisposals,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(DisposalMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', assetId: 'asset_id', buyerId: 'buyer_id' }
      )
      return { ...found, rows: found.rows.map(toDisposal) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, DisposalDto> = {
    query: GetDisposal,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Elden çıkarma bulunamadı.'))
      return toDisposal(row)
    },
  }
  return [list, page, get]
}

export function disposalCommandHandlers(t: DisposalTables, refs: DisposalRefs, invoice: OpenSaleInvoice) {
  const table = t.disposals
  const create: CommandHandlerRegistration<DisposalInput, DisposalDto> = {
    command: CreateDisposal,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readDisposalInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: DisposalRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(DisposalSequence.code),
        ...columnsOf(input),
        invoice_id: null,
        cost: null,
        accumulated: null,
        status: DisposalMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toDisposal(row)
    },
  }

  const update: CommandHandlerRegistration<DisposalInput & { id: string; version: number }, DisposalDto> = {
    command: UpdateDisposal,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readDisposalInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Elden çıkarma bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: DisposalRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, disposalChanges(before, after))
      return toDisposal(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteDisposal,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Elden çıkarma bulunamadı.'))
      assertEditable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(t, invoice, CompleteDisposal, 'complete')]
}
