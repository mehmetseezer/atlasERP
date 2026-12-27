/** Satın alma · İthalat dosyaları: liste, dosya, masraflar ve maliyete dağıtım. */
import { __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  AddImportCost,
  AddImportOrder,
  AllocateImportFile,
  CreateImportFile,
  DeleteImportFile,
  GetImportFile,
  GetPurchaseLookups,
  ListImportOrders,
  PageImportFiles,
  RemoveImportCost,
  RemoveImportLine,
  UndoImportAllocation,
  UpdateImportFile,
  type ImportCostInput,
  type ImportFileDetailDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, trPrice, trQty, type FormFailure } from '../form-errors.ts'

const STATUS = translated({ open: { text: 'Açık', variant: 'info' }, allocated: { text: 'Maliyete dağıtıldı', variant: 'success' } } as const)
const KINDS = translated({ freight: 'Navlun', customs: 'Gümrük vergisi ve harç', insurance: 'Sigorta', brokerage: 'Gümrük müşavirliği', storage: 'Ardiye ve elleçleme', other: 'Diğer' } as const)
const BASES = translated({ value: 'Mal bedeli', qty: 'Miktar', weight: 'Ağırlık' } as const)
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'title', label: 'Tanım' },
  { value: 'transportNo', label: 'Konşimento no' },
  { value: 'declarationNo', label: 'Beyanname no' },
])
const HEADER = ['title', 'transportNo', 'declarationNo', 'declarationDate', 'arrivalDate', 'notes'] as const
const COST = ['kind', 'basis', 'description', 'supplierId', 'documentNo', 'currencyCode', 'amount', 'rate'] as const
type Values = Record<string, string>

const read = (ctx: HttpRequestContext, names: readonly string[]): Values => Object.fromEntries(names.map((n) => [n, str(ctx.body[n]).trim()]))
const filled = (v: Values) => Object.fromEntries(Object.entries(v).filter(([, x]) => x))
const options = (labels: Readonly<Record<string, string>>) => Object.entries(labels).map(([value, label]) => ({ value, label }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageImportFiles, { grid })
  return respond.view('purchase::imports/index', {
    ...pageGrid(grid, page, FIELDS, (f) => ({
      href: ctx.url('imports.show', { id: f.id }),
      number: f.number,
      cells: [f.title, f.transportNo, f.declarationNo, dmy(f.arrivalDate)],
      badge: STATUS[f.status],
    })),
    canManage: await ctx.can('purchase.import.manage'),
    links: { create: ctx.url('imports.new') },
  })
}

interface Attempt {
  readonly failure?: FormFailure
  readonly header?: Values
  readonly lines?: Readonly<Record<string, { readonly qty: string; readonly weight: string }>>
  readonly cost?: Values
}

const SAVED: Record<string, string> = translated({
  created: 'Dosya açıldı. Siparişleri ve masrafları ekleyin.',
  header: 'Dosya kaydedildi.',
  order: 'Siparişin kabul edilmiş malı eklendi.',
  line: 'Satır dosyadan çıkarıldı.',
  cost: 'Masraf eklendi.',
  'cost-removed': 'Masraf silindi.',
  allocate: 'Masraf malın stok maliyetine eklendi.',
  undo: 'Dağıtım geri alındı; dosya yeniden düzenlenebilir.',
})

async function form(ctx: HttpRequestContext, doc: ImportFileDetailDto | undefined, attempt: Attempt = {}): Promise<HttpResponse> {
  const [canManage, canAllocate] = await Promise.all([ctx.can('purchase.import.manage'), ctx.can('purchase.import.allocate')])
  const editable = canManage && doc?.status !== 'allocated'
  const [lookups, orders] = doc && editable ? await Promise.all([ctx.queries.ask(GetPurchaseLookups, {}), ctx.queries.ask(ListImportOrders, {})]) : [undefined, []]
  const at = (name: string, params: Record<string, string> = {}) => (doc ? ctx.url(name, { id: doc.id, ...params }) : '')
  const saved = SAVED[str(ctx.query.saved)]
  return respond.view(
    'purchase::imports/form',
    {
      doc: doc ?? null,
      editable,
      values: attempt.header ?? { title: doc?.title ?? '', transportNo: doc?.transportNo ?? '', declarationNo: doc?.declarationNo ?? '', declarationDate: doc?.declarationDate ?? '', arrivalDate: doc?.arrivalDate ?? '', notes: doc?.notes ?? '' },
      badge: doc ? STATUS[doc.status] : null,
      meta: doc
        ? [
            { icon: 'ti ti-package', text: __('Mal bedeli {goodsTotal} TL', { goodsTotal: trMoney(doc.goodsTotal) }) },
            { icon: 'ti ti-coins', text: __('Masraf {costTotal} TL', { costTotal: trMoney(doc.costTotal) }) },
            ...(doc.allocatedAt ? [{ icon: 'ti ti-calendar', text: __('Dağıtım {allocatedAt}', { allocatedAt: dmy(doc.allocatedAt) }) }] : []),
          ]
        : [],
      result: doc?.status === 'allocated' ? __('{inventoryValue} TL eldeki malın stok değerine, {varianceValue} TL çıkmış malın maliyetine eklendi.', { inventoryValue: trMoney(doc.inventoryValue), varianceValue: trMoney(doc.varianceValue) }) : '',
      problem: doc?.problem ?? '',
      canAllocate: canAllocate && doc?.status === 'open' && !doc.problem,
      canUndo: canAllocate && doc?.status === 'allocated',
      lines: (doc?.lines ?? []).map((l) => ({
        id: l.id,
        orderNo: l.orderNo,
        orderHref: ctx.url('orders.show', { id: l.orderId }),
        supplier: l.supplierName,
        name: l.description,
        code: l.variantCode,
        uomCode: l.uomCode,
        qty: attempt.lines?.[l.id]?.qty ?? trQty(l.qty),
        available: trQty(l.available),
        weight: attempt.lines?.[l.id]?.weight ?? trQty(l.weight ?? ''),
        goods: trMoney(l.goodsValue),
        share: trMoney(l.share),
        unit: trPrice(l.landedUnitCost),
        remove: at('imports.remove-line', { lineId: l.id }),
      })),
      costs: (doc?.costs ?? []).map((c) => ({
        texts: [KINDS[c.kind], c.description, c.supplierName, c.documentNo, BASES[c.basis]],
        amount: `${trMoney(c.amount)} ${c.currencyCode}`,
        rate: c.currencyCode === 'TRY' ? '' : trPrice(c.rate),
        local: trMoney(c.amountLocal),
        label: `${KINDS[c.kind]} ${trMoney(c.amount)} ${c.currencyCode}`,
        remove: at('imports.remove-cost', { costId: c.id }),
      })),
      costValues: attempt.cost ?? { kind: 'freight', basis: 'value', currencyCode: 'TRY', description: '', supplierId: '', documentNo: '', amount: '', rate: '' },
      costOptions: { kinds: options(KINDS), bases: options(BASES), currencies: (lookups?.currencies ?? []).map((c) => ({ value: c, label: c })), suppliers: (lookups?.suppliers ?? []).map((s) => ({ value: s.id, label: s.name })) },
      orders: orders.map((o) => ({ value: o.id, label: `${o.number} · ${o.supplierName}` })),
      ...(attempt.failure ? { failure: attempt.failure } : saved ? { saved } : {}),
      links: {
        index: ctx.url('imports.index'),
        action: doc ? at('imports.update') : ctx.url('imports.store'),
        addOrder: at('imports.add-order'),
        addCost: at('imports.add-cost'),
        allocate: at('imports.allocate'),
        undo: at('imports.undo'),
        remove: at('imports.destroy'),
      },
    },
    attempt.failure ? 422 : 200
  )
}

const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetImportFile, { id: ctx.params.id! })
const back = (ctx: HttpRequestContext, id: string, saved: string) => respond.redirect(`${ctx.url('imports.show', { id })}?saved=${saved}`)

export const create = (ctx: HttpRequestContext) => form(ctx, undefined)
export const show = async (ctx: HttpRequestContext) => form(ctx, await load(ctx))

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const header = read(ctx, HEADER)
  try {
    return back(ctx, (await ctx.commands.dispatch(CreateImportFile, { title: '', ...filled(header) })).id, 'created')
  } catch (error) {
    return form(ctx, undefined, { header, failure: formFailure(error) })
  }
}

/** Komutu çalıştırır; hata olursa dosyayı girilenlerle yeniden gösterir. */
async function step(ctx: HttpRequestContext, saved: string, run: (doc: ImportFileDetailDto) => Promise<unknown>, attempt: Attempt = {}): Promise<HttpResponse> {
  const doc = await load(ctx)
  try {
    await run(doc)
    return back(ctx, doc.id, saved)
  } catch (error) {
    return form(ctx, doc, { ...attempt, failure: formFailure(error) })
  }
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const header = read(ctx, HEADER)
  const ids = Object.keys(ctx.body).flatMap((k) => (k.startsWith('qty_') ? [k.slice(4)] : []))
  const lines = Object.fromEntries(ids.map((id) => [id, { qty: str(ctx.body[`qty_${id}`]).trim(), weight: str(ctx.body[`weight_${id}`]).trim() }]))
  return step(
    ctx,
    'header',
    (doc) =>
      ctx.commands.dispatch(UpdateImportFile, {
        id: doc.id,
        version: Number(ctx.body.version) || doc.version,
        title: '',
        ...filled(header),
        lines: Object.entries(lines).map(([id, l]) => ({ id, qty: l.qty, ...(l.weight ? { weight: l.weight } : {}) })),
      }),
    { header, lines }
  )
}

export const addOrder = (ctx: HttpRequestContext) => step(ctx, 'order', (doc) => ctx.commands.dispatch(AddImportOrder, { id: doc.id, orderId: str(ctx.body.orderId) }))
export const removeLine = (ctx: HttpRequestContext) => step(ctx, 'line', (doc) => ctx.commands.dispatch(RemoveImportLine, { id: doc.id, lineId: ctx.params.lineId! }))
export const removeCost = (ctx: HttpRequestContext) => step(ctx, 'cost-removed', (doc) => ctx.commands.dispatch(RemoveImportCost, { id: doc.id, costId: ctx.params.costId! }))
export function addCost(ctx: HttpRequestContext): Promise<HttpResponse> {
  const cost = read(ctx, COST)
  // Türü ve dağıtımı komut denetler.
  return step(ctx, 'cost', (doc) => ctx.commands.dispatch(AddImportCost, { ...(filled(cost) as unknown as ImportCostInput), id: doc.id }), { cost })
}
export const act = (action: 'allocate' | 'undo') => (ctx: HttpRequestContext) =>
  step(ctx, action, (doc) => ctx.commands.dispatch(action === 'allocate' ? AllocateImportFile : UndoImportAllocation, { id: doc.id, version: Number(ctx.body.version) || doc.version }))

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteImportFile, { id: ctx.params.id! })
    return respond.redirect(ctx.url('imports.index'))
  } catch (error) {
    return form(ctx, await load(ctx), { failure: formFailure(error) })
  }
}
