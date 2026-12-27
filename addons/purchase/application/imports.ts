/**
 * İthalat dosyası (ADR-0051, D365 "Landed cost"): stoka kabul edilmiş mala navlun, gümrük ve sigorta gibi masraflar
 * bedele, miktara ya da ağırlığa göre dağıtılır ve stok maliyetine eklenir. Açık → dağıtıldı; dağıtım geri alınabilir.
 */
import { DomainError, Money, NotFoundError, ValidationError, convertMoney, __, sourceText, translated } from '@atlas/kernel'
import { ID, InputReader, readPageRequest, tablePage, type CommandHandlerRegistration, type HandlerContext, type PageRequest, type PageResult, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  AddImportCost,
  AddImportOrder,
  AllocateImportFile,
  CreateImportFile,
  DeleteImportFile,
  GetImportFile,
  IMPORT_COST_BASES,
  IMPORT_COST_KINDS,
  ListImportOrders,
  PageImportFiles,
  RemoveImportCost,
  RemoveImportLine,
  UndoImportAllocation,
  UpdateImportFile,
  type ImportCostBasisDto,
  type ImportCostInput,
  type ImportCostKindDto,
  type ImportFileDetailDto,
  type ImportFileDto,
  type ImportFileInput,
} from '../contracts/index.ts'
import { basisProblem, freeStart, goodsValue, shareCosts } from '../domain/import-cost.ts'
import { netUnitPrice, normalizeQty, qty, qtyText, sumQty } from '../domain/purchase.ts'
import { DATE, LOCAL_CURRENCY, today, type PurchaseDeps } from './deps.ts'
import { QTY } from './lines.ts'
import { loadOrder, orderRule } from './orders.ts'
import type { ImportCostRow, ImportFileRow, ImportLineRow, OrderLineRow, OrderRow } from './rows.ts'
import { supplierNames, variantNames } from './supplier-prices.ts'

export const IMPORT_RESOURCE = 'purchase.import-file'
export const IMPORT_SEQUENCE = translated({ code: 'purchase.import-file', pattern: 'ITH-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'İthalat dosyası' } as const)
const READ = { permission: 'purchase.import.read' } as const
const MANAGE = { permission: 'purchase.import.manage' } as const
const ALLOCATE = { permission: 'purchase.import.allocate' } as const
/** Malın stoka girdiği kabul hareketi (receipts.ts); hizmet satırının ve elle kabulün stok değeri yoktur. */
const STOCK_RECEIPT = 'stock.receipt'
const AMOUNT = /^\d{1,13}(?:[.,]\d{1,2})?$/
const RATE = /^\d{1,9}(?:[.,]\d{1,6})?$/

type Ctx = Omit<HandlerContext, 'publish'>
const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])
const local = (text: string) => Money.parse(text, LOCAL_CURRENCY)

const toDto = (f: ImportFileRow): ImportFileDto => ({
  id: f.id,
  number: f.number,
  title: f.title,
  status: f.status,
  transportNo: f.transport_no,
  declarationNo: f.declaration_no,
  declarationDate: f.declaration_date,
  arrivalDate: f.arrival_date,
  notes: f.notes,
  allocatedAt: f.allocated_at,
  inventoryValue: f.inventory_value,
  varianceValue: f.variance_value,
  version: f.version,
  createdAt: f.created_at,
})

/** Sipariş satırı başına stoka kabul edilen miktar ve başka dosyaların aldığı aralıklar */
async function availability(deps: PurchaseDeps, lineIds: readonly string[], fileId = '') {
  const [moves, used] = lineIds.length
    ? await Promise.all([
        deps.t.moves.select({ where: { order_line_id: { in: lineIds }, kind: 'receipt', source_type: STOCK_RECEIPT, is_cancelled: 0 } }),
        deps.t.importLines.select({ where: { order_line_id: { in: lineIds }, file_id: { not: fileId } } }),
      ])
    : [[], []]
  return new Map(
    lineIds.map((id) => {
      const others = used.filter((u) => u.order_line_id === id)
      const received = sumQty(moves.filter((m) => m.order_line_id === id).map((m) => m.qty))
      const left = qty(received).subtract(qty(sumQty(others.map((u) => u.qty))))
      return [id, { received, others, left: left.isNegative() ? '0' : qtyText(left) }]
    })
  )
}

/** Dosyanın satırları siparişleriyle; satır payları kayıtlı ya da önizleme */
async function load(deps: PurchaseDeps, f: ImportFileRow) {
  const [rows, costs] = await Promise.all([
    deps.t.importLines.find({ file_id: f.id }, { orderBy: [['sequence', 'asc']] }),
    deps.t.importCosts.find({ file_id: f.id }, { orderBy: [['sequence', 'asc']] }),
  ])
  const [orders, orderLines, free] = await Promise.all([
    rows.length ? deps.t.orders.select({ where: { id: { in: rows.map((r) => r.order_id) } } }) : [],
    rows.length ? deps.t.orderLines.select({ where: { id: { in: rows.map((r) => r.order_line_id) } } }) : [],
    availability(deps, rows.map((r) => r.order_line_id), f.id),
  ])
  const [orderOf, lineOf] = [new Map(orders.map((o) => [o.id, o])), new Map(orderLines.map((l) => [l.id, l]))]
  const lines = rows.map((row) => {
    const [order, line] = [orderOf.get(row.order_id)!, lineOf.get(row.order_line_id)!]
    const value = goodsValue({ subtotal: line.line_subtotal, ordered: line.qty_ordered }, row.qty, order.currency_code, order.rate, LOCAL_CURRENCY)
    return { row, order, line, value, free: free.get(line.id)! }
  })
  const targets = lines.map((l) => ({ value: l.value, qty: l.row.qty, weight: l.row.weight }))
  const problem = !lines.length
    ? __('Dosyaya sipariş ekleyin.')
    : !costs.length
      ? __('Masraf ekleyin.')
      : (lines.map((l) => (qty(l.row.qty).compare(qty(l.free.left)) > 0 ? __('{number} · {description}: en çok {left} alınabilir.', { number: l.order.number, description: l.line.description, left: l.free.left }) : '')).find(Boolean) ??
        costs.flatMap((c) => basisProblem(c.basis as ImportCostBasisDto, targets) ?? []).map((p) => __('Dağıtım yapılamıyor: {value}.', { value: p }))[0] ??
        '')
  const shares =
    f.status === 'allocated'
      ? rows.map((r) => local(r.allocated))
      : problem
        ? rows.map(() => Money.zero(LOCAL_CURRENCY))
        : shareCosts(costs.map((c) => ({ basis: c.basis as ImportCostBasisDto, amount: local(c.amount_local) })), targets, LOCAL_CURRENCY)
  return { lines, costs, shares, problem }
}

async function detail(deps: PurchaseDeps, id: string): Promise<ImportFileDetailDto> {
  const f = await deps.t.importFiles.findOne({ id })
  if (!f) throw new NotFoundError(__('İthalat dosyası bulunamadı.'))
  const { lines, costs, shares, problem } = await load(deps, f)
  const supplierIds = [...new Set([...lines.map((l) => l.order.supplier_id), ...costs.flatMap((c) => c.supplier_id ?? [])])]
  const [names, variants] = await Promise.all([supplierNames(deps, supplierIds), variantNames(deps)])
  const sum = (values: readonly Money[]) => values.reduce((a, b) => a.add(b), Money.zero(LOCAL_CURRENCY)).toDecimalString()
  return {
    ...toDto(f),
    lines: lines.map(({ row, order, line, value, free }, i) => ({
      id: row.id,
      orderId: order.id,
      orderNo: order.number,
      supplierName: names.get(order.supplier_id)?.name ?? '',
      variantId: row.variant_id,
      variantCode: variants.get(row.variant_id)?.code ?? '',
      description: line.description,
      uomCode: line.uom_code,
      qty: row.qty,
      available: free.left,
      weight: row.weight,
      goodsValue: value.toDecimalString(),
      share: shares[i]!.toDecimalString(),
      landedUnitCost: netUnitPrice(value.add(shares[i]!).toDecimalString(), row.qty),
    })),
    costs: costs.map((c) => ({
      id: c.id,
      kind: c.kind as ImportCostKindDto,
      basis: c.basis as ImportCostBasisDto,
      description: c.description,
      supplierId: c.supplier_id,
      supplierName: c.supplier_id ? (names.get(c.supplier_id)?.name ?? '') : '',
      documentNo: c.document_no,
      currencyCode: c.currency_code,
      amount: c.amount,
      rate: c.rate,
      amountLocal: c.amount_local,
    })),
    goodsTotal: sum(lines.map((l) => l.value)),
    costTotal: sum(costs.map((c) => local(c.amount_local))),
    problem: f.status === 'open' ? problem : '',
  }
}

function readHeader(r: InputReader): ImportFileInput {
  const title = r.text('title', { required: true, max: 200 }) ?? ''
  const date = (name: string) => r.text(name, { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const optional = { transportNo: r.text('transportNo', { max: 60 }), declarationNo: r.text('declarationNo', { max: 60 }), declarationDate: date('declarationDate'), arrivalDate: date('arrivalDate'), notes: r.text('notes', { max: 1000 }) }
  return { title, ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v)) }
}
const headerColumns = (v: ImportFileInput) => ({
  title: v.title,
  transport_no: v.transportNo ?? '',
  declaration_no: v.declarationNo ?? '',
  declaration_date: v.declarationDate ?? null,
  arrival_date: v.arrivalDate ?? null,
  notes: v.notes ?? '',
})

const withId = (input: unknown, other?: string) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const second = other ? (r.text(other, { required: true, pattern: ID }) ?? '') : ''
  r.done()
  return { id, second }
}
const versioned = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  r.done()
  return { id, version }
}

export function importQueryHandlers(deps: PurchaseDeps) {
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ImportFileDto>> = {
    query: PageImportFiles,
    access: READ,
    async handle(input, ctx) {
      const found = await tablePage<ImportFileRow>(
        deps.t.importFiles,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(IMPORT_RESOURCE) } }], open: [{ status: 'open' }] }, orderBy: [['number', 'desc']] },
        readPageRequest(new InputReader(input)),
        { number: 'number', title: 'title', transportNo: 'transport_no', declarationNo: 'declaration_no' }
      )
      return { ...found, rows: found.rows.map(toDto) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ImportFileDetailDto> = { query: GetImportFile, access: READ, handle: ({ id }) => detail(deps, id) }
  const orders: QueryHandlerRegistration<Record<string, never>, ReadonlyArray<{ readonly id: string; readonly number: string; readonly supplierName: string }>> = {
    query: ListImportOrders,
    access: MANAGE,
    async handle(_input, ctx) {
      const visible = await deps.t.orders.select({ where: { status: { in: ['confirmed', 'done'] }, receipt_status: { not: 'none' } }, anyOf: [await orderRule(ctx)], orderBy: [['number', 'desc']] })
      if (!visible.length) return []
      const lines = await deps.t.orderLines.select({ where: { order_id: { in: visible.map((o) => o.id) } } })
      const free = await availability(deps, lines.map((l) => l.id))
      const open = new Set(lines.filter((l) => !qty(free.get(l.id)!.left).isZero()).map((l) => l.order_id))
      const found = visible.filter((o) => open.has(o.id))
      const names = await supplierNames(deps, [...new Set(found.map((o) => o.supplier_id))])
      return found.map((o) => ({ id: o.id, number: o.number, supplierName: names.get(o.supplier_id)?.name ?? '' }))
    },
  }
  return [page, get, orders]
}

export function importCommandHandlers(deps: PurchaseDeps) {
  const { t } = deps

  async function lock(id: string, status: ImportFileRow['status'] = 'open'): Promise<ImportFileRow> {
    const f = await t.importFiles.lockForUpdate({ id })
    if (!f) throw new NotFoundError(__('İthalat dosyası bulunamadı.'))
    if (f.status !== status) throw new DomainError(status === 'open' ? __('Dosyanın masrafı dağıtılmış; değiştirmek için önce dağıtımı geri alın.') : __('Dosyanın masrafı dağıtılmamış.'))
    return f
  }
  /** Satır ya da masraf değişince dosyanın sürümü de artar. */
  async function touch(ctx: Ctx, f: ImportFileRow, version = f.version, patch: Partial<ImportFileRow> = {}) {
    await t.importFiles.updateVersioned({ id: f.id }, version, { ...patch, updated_at: ctx.now().toISOString() })
    ctx.audit.resource(IMPORT_RESOURCE, f.id)
    return detail(deps, f.id)
  }
  const nextSequence = (rows: ReadonlyArray<{ sequence: number }>) => Math.max(0, ...rows.map((r) => r.sequence)) + 10

  const create: CommandHandlerRegistration<ImportFileInput, ImportFileDetailDto> = {
    command: CreateImportFile,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const value = readHeader(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const row: ImportFileRow = { id: ctx.newId(), company_id: ctx.companyId!, number: await ctx.sequences.next(IMPORT_SEQUENCE.code), ...headerColumns(input), status: 'open', allocated_at: null, inventory_value: '0.00', variance_value: '0.00', version: 1, created_at: now, updated_at: now }
      await t.importFiles.insert(row)
      ctx.audit.resource(IMPORT_RESOURCE, row.id)
      return detail(deps, row.id)
    },
  }

  type Update = ImportFileInput & { id: string; version: number; lines?: ReadonlyArray<{ readonly id: string; readonly qty: string; readonly weight?: string }> }
  const update: CommandHandlerRegistration<Update, ImportFileDetailDto> = {
    command: UpdateImportFile,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readHeader(r)
      const raw = (input as { lines?: unknown } | null)?.lines
      const lines = (Array.isArray(raw) ? raw : []).map((item) => {
        const l = new InputReader(item)
        const lineId = l.text('id', { required: true, pattern: ID }) ?? ''
        const number = (name: string, required: boolean) => l.text(name, { required, pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') })?.replace(',', '.')
        const [amount, weight] = [number('qty', true) ?? '', number('weight', false)]
        if (!l.issues.length && qty(amount).isZero()) l.issues.push({ path: 'qty', message: __('sıfırdan büyük olmalı') })
        r.absorb(`lines.${lineId}`, l)
        return { id: lineId, qty: amount, ...(weight ? { weight } : {}) }
      })
      r.done()
      return { id, version, ...value, ...(raw === undefined ? {} : { lines }) }
    },
    async handle(input, ctx) {
      const f = await lock(input.id)
      if (input.lines) {
        const rows = new Map((await t.importLines.find({ file_id: f.id })).map((l) => [l.id, l]))
        const free = await availability(deps, [...rows.values()].map((l) => l.order_line_id), f.id)
        const issues = input.lines.flatMap((l) => {
          const row = rows.get(l.id)
          if (!row) return [{ path: `lines.${l.id}.qty`, message: __('dosyada olmayan satır') }]
          const { left } = free.get(row.order_line_id)!
          return qty(l.qty).compare(qty(left)) > 0 ? [{ path: `lines.${l.id}.qty`, message: __('en çok {left} (kabul edilen ve başka dosyada olmayan)', { left }) }] : []
        })
        if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
        for (const l of input.lines) await t.importLines.update({ id: l.id }, { qty: normalizeQty(l.qty), weight: l.weight ? normalizeQty(l.weight) : null })
      }
      return touch(ctx, f, input.version, headerColumns(input))
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteImportFile,
    access: MANAGE,
    validate: (input) => ({ id: withId(input).id }),
    async handle({ id }, ctx) {
      const f = await lock(id)
      await t.importLines.delete({ file_id: f.id })
      await t.importCosts.delete({ file_id: f.id })
      await t.importFiles.delete({ id: f.id })
      ctx.audit.resource(IMPORT_RESOURCE, f.id, { number: { before: f.number } })
    },
  }

  const addOrder: CommandHandlerRegistration<{ id: string; orderId: string }, ImportFileDetailDto> = {
    command: AddImportOrder,
    access: MANAGE,
    validate(input) {
      const { id, second } = withId(input, 'orderId')
      return { id, orderId: second }
    },
    async handle(input, ctx) {
      const f = await lock(input.id)
      const o: OrderRow = await loadOrder(deps, ctx, input.orderId)
      const rows = await t.importLines.find({ file_id: f.id })
      const lines: OrderLineRow[] = (await t.orderLines.find({ order_id: o.id }, { orderBy: [['sequence', 'asc']] })).filter((l) => !rows.some((r) => r.order_line_id === l.id))
      const free = await availability(deps, lines.map((l) => l.id), f.id)
      const open = lines.filter((l) => !qty(free.get(l.id)!.left).isZero())
      if (!open.length) throw invalid('orderId', __('Siparişte stoka kabul edilmiş ve başka dosyaya alınmamış mal yok.'))
      let sequence = nextSequence(rows)
      for (const l of open) {
        const row: ImportLineRow = { id: ctx.newId(), company_id: f.company_id, file_id: f.id, sequence, order_id: o.id, order_line_id: l.id, variant_id: l.variant_id, qty: free.get(l.id)!.left, weight: null, skip_qty: '0', allocated: '0.00' }
        await t.importLines.insert(row)
        sequence += 10
      }
      return touch(ctx, f)
    },
  }

  const removeLine: CommandHandlerRegistration<{ id: string; lineId: string }, ImportFileDetailDto> = {
    command: RemoveImportLine,
    access: MANAGE,
    validate(input) {
      const { id, second } = withId(input, 'lineId')
      return { id, lineId: second }
    },
    async handle(input, ctx) {
      const f = await lock(input.id)
      await t.importLines.delete({ id: input.lineId, file_id: f.id })
      return touch(ctx, f)
    },
  }

  const addCost: CommandHandlerRegistration<ImportCostInput & { id: string }, ImportFileDetailDto> = {
    command: AddImportCost,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const pick = <T extends string>(name: string, options: readonly T[]) => (r.text(name, { required: true, pattern: new RegExp(`^(${options.join('|')})$`), patternMessage: __('listeden seçin') }) ?? options[0]!) as T
      const [kind, basis] = [pick('kind', IMPORT_COST_KINDS), pick('basis', IMPORT_COST_BASES)]
      const currencyCode = r.text('currencyCode', { required: true, pattern: /^[A-Z]{3}$/, patternMessage: __('para birimi kodu') }) ?? ''
      const amount = r.text('amount', { required: true, pattern: AMOUNT, patternMessage: __('en çok 2 ondalıklı pozitif sayı') })?.replace(',', '.') ?? ''
      if (/^[0.]+$/.test(amount)) r.issues.push({ path: 'amount', message: __('sıfırdan büyük olmalı') })
      const rate = r.text('rate', { pattern: RATE, patternMessage: __('en çok 6 ondalıklı pozitif sayı') })?.replace(',', '.')
      if (rate && /^[0.]+$/.test(rate)) r.issues.push({ path: 'rate', message: __('sıfırdan büyük olmalı') })
      const optional = { description: r.text('description', { max: 200 }), supplierId: r.text('supplierId', { pattern: ID }), documentNo: r.text('documentNo', { max: 60 }), rate }
      r.done()
      return { id, kind, basis, currencyCode, amount, ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v)) }
    },
    async handle(input, ctx) {
      const f = await lock(input.id)
      if (!(await deps.refs.currencies()).includes(input.currencyCode)) throw invalid('currencyCode', __('tanımlı bir para birimi seçin'))
      const rate = input.currencyCode === LOCAL_CURRENCY ? '1' : (input.rate ?? (await deps.refs.rate(input.currencyCode, today(ctx))))
      if (!rate) throw invalid('rate', __('{currencyCode} için bugünün kuru yok; kuru girin', { currencyCode: input.currencyCode }))
      if (input.supplierId && !(await supplierNames(deps, [input.supplierId])).has(input.supplierId)) throw invalid('supplierId', __('cari bulunamadı'))
      const amount = Money.parse(input.amount, input.currencyCode)
      const rows = await t.importCosts.find({ file_id: f.id })
      const row: ImportCostRow = {
        id: ctx.newId(),
        company_id: f.company_id,
        file_id: f.id,
        sequence: nextSequence(rows),
        kind: input.kind,
        basis: input.basis,
        description: input.description ?? '',
        supplier_id: input.supplierId ?? null,
        document_no: input.documentNo ?? '',
        currency_code: input.currencyCode,
        amount: amount.toDecimalString(),
        rate,
        amount_local: (input.currencyCode === LOCAL_CURRENCY ? amount : convertMoney(amount, rate, LOCAL_CURRENCY)).toDecimalString(),
      }
      await t.importCosts.insert(row)
      return touch(ctx, f)
    },
  }

  const removeCost: CommandHandlerRegistration<{ id: string; costId: string }, ImportFileDetailDto> = {
    command: RemoveImportCost,
    access: MANAGE,
    validate(input) {
      const { id, second } = withId(input, 'costId')
      return { id, costId: second }
    },
    async handle(input, ctx) {
      const f = await lock(input.id)
      await t.importCosts.delete({ id: input.costId, file_id: f.id })
      return touch(ctx, f)
    },
  }

  const stockLine = (row: ImportLineRow, orderNo: string, skipQty: string, amount: Money) => ({ orderId: row.order_id, orderNo, lineId: row.order_line_id, qty: row.qty, skipQty, amount: amount.toDecimalString() })

  const allocate: CommandHandlerRegistration<{ id: string; version: number }, ImportFileDetailDto> = {
    command: AllocateImportFile,
    access: ALLOCATE,
    validate: versioned,
    async handle(input, ctx) {
      const f = await lock(input.id)
      if (!deps.modules.has('stock')) throw new DomainError(__('Masraf stok maliyetine eklenir; stok modülü kurulu değil.'))
      // Aynı siparişi paylaşan iki dosya aynı anda dağıtılırsa aralıkları çakışmasın.
      for (const id of [...new Set((await t.importLines.find({ file_id: f.id })).map((l) => l.order_id))].sort()) await t.orders.lockForUpdate({ id })
      const { lines, shares, problem } = await load(deps, f)
      if (problem) throw new DomainError(problem)
      const taken = await t.importFiles.find({ status: 'allocated' })
      const allocated = new Set(taken.map((x) => x.id))
      const requests = lines.map(({ row, order, line, free }, i) => {
        const skip = freeStart(free.received, row.qty, free.others.filter((o) => allocated.has(o.file_id)).map((o) => ({ start: o.skip_qty, size: o.qty })))
        if (skip === undefined) throw new DomainError(__('{number} · {description}: kalan miktar başka dosyaların payları arasında bölünmüş; o dosyaların dağıtımını geri alıp yeniden dağıtın.', { number: order.number, description: line.description }))
        return stockLine(row, order.number, skip, shares[i]!)
      })
      const result = await deps.warehouses.addCost({ documentNo: f.number, lines: requests })
      for (const [i, { row }] of lines.entries()) await t.importLines.update({ id: row.id }, { skip_qty: requests[i]!.skipQty, allocated: requests[i]!.amount })
      await ctx.activity.note(IMPORT_RESOURCE, f.id, sourceText('Masraf dağıtıldı: {inventoryValue} stok değerine, {varianceValue} çıkmış malın maliyetine.', { inventoryValue: result.inventoryValue, varianceValue: result.varianceValue }))
      return touch(ctx, f, input.version, { status: 'allocated', allocated_at: ctx.now().toISOString(), inventory_value: result.inventoryValue, variance_value: result.varianceValue })
    },
  }

  const undo: CommandHandlerRegistration<{ id: string; version: number }, ImportFileDetailDto> = {
    command: UndoImportAllocation,
    access: ALLOCATE,
    validate: versioned,
    async handle(input, ctx) {
      const f = await lock(input.id, 'allocated')
      const { lines } = await load(deps, f)
      await deps.warehouses.addCost({ documentNo: f.number, lines: lines.map(({ row, order }) => stockLine(row, order.number, row.skip_qty, local(row.allocated).negate())) })
      await t.importLines.update({ file_id: f.id }, { skip_qty: '0', allocated: '0.00' })
      await ctx.activity.note(IMPORT_RESOURCE, f.id, sourceText('Masraf dağıtımı geri alındı.'))
      return touch(ctx, f, input.version, { status: 'open', allocated_at: null, inventory_value: '0.00', variance_value: '0.00' })
    },
  }

  return [create, update, remove, addOrder, removeLine, addCost, removeCost, allocate, undo]
}
