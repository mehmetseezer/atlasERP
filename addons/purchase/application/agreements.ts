/**
 * Çerçeve sözleşme (Modül Kitapçığı 15.4, 15.6 iş kuralları 1 ve 7): tedarikçiyle dönemsel fiyat
 * (price) veya fiyat ve miktar (quantity) anlaşması. Etkin sözleşmenin fiyatı siparişte önceliklidir;
 * onaylı siparişler çekilen miktara yazılır, taahhüt aşılınca uyarı verilir; süresi dolan
 * sözleşmeden sipariş çekilemez.
 */
import { DomainError, NotFoundError, ValidationError, __, sourceText, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type InputIssue,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  ActivateAgreement,
  CancelAgreement,
  CreateAgreement,
  CreateOrderFromAgreement,
  DeleteAgreement,
  GetAgreement,
  ListAgreements,
  UpdateAgreement,
  type AgreementDetailDto,
  type AgreementDto,
  type AgreementInput,
  type AgreementStatusDto,
} from '../contracts/index.ts'
import { normalizeQty, qty, qtyText } from '../domain/purchase.ts'
import { DATE, LOCAL_CURRENCY, O_CREATE, today, type PurchaseDeps } from './deps.ts'
import { PRICE, QTY } from './lines.ts'
import { createOrder, orderLink, type OrderHooks } from './orders.ts'
import type { AgreementLineRow, AgreementRow, OrderLineRow, OrderRow } from './rows.ts'
import { supplierNames, variantNames } from './supplier-prices.ts'

type Ctx = Omit<HandlerContext, 'publish'>
export const AGREEMENT_SEQUENCE = translated({
  code: 'purchase.agreement',
  pattern: 'CS-{YYYY}-{SEQ:4}',
  reset: 'yearly',
  label: 'Çerçeve sözleşme',
} as const)
export const AGREEMENT_RESOURCE = 'purchase.agreement'
const A_READ = { permission: 'purchase.agreement.read' } as const
const A_MANAGE = { permission: 'purchase.agreement.manage' } as const
const DAY = 86_400_000
const dot = (v: string) => v.replace(',', '.')

export function statusOf(a: Pick<AgreementRow, 'status' | 'valid_to'>, date: string): AgreementStatusDto {
  return a.status === 'active' && a.valid_to < date ? 'expired' : a.status
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)

export function usage(l: Pick<AgreementLineRow, 'qty_committed' | 'qty_ordered'>): string {
  const committed = qty(l.qty_committed)
  if (committed.isZero()) return ''
  // Yüzde, bir ondalık: (çekilen × 1000 / taahhüt) yuvarlanır.
  const tenths = Math.round((Number(qty(l.qty_ordered).rescale(3).value) * 1000) / Number(committed.rescale(3).value))
  return `${Math.floor(tenths / 10)}.${tenths % 10}`
}

async function load(deps: PurchaseDeps, id: string, lock = false): Promise<AgreementRow> {
  const row = lock ? await deps.t.agreements.lockForUpdate({ id }) : await deps.t.agreements.findOne({ id })
  if (!row) throw new NotFoundError(__('Çerçeve sözleşme bulunamadı.'))
  return row
}

type Names = ReadonlyMap<string, { code: string; name: string }>
function toDto(a: AgreementRow, suppliers: Names, date: string): AgreementDto {
  const status = statusOf(a, date)
  return {
    id: a.id,
    number: a.number,
    supplierId: a.supplier_id,
    supplierName: suppliers.get(a.supplier_id)?.name ?? '',
    type: a.type,
    validFrom: a.valid_from,
    validTo: a.valid_to,
    currencyCode: a.currency_code,
    status,
    notes: a.notes,
    daysLeft: status === 'active' ? daysBetween(date, a.valid_to) : null,
    version: a.version,
    createdAt: a.created_at,
  }
}

async function detail(deps: PurchaseDeps, ctx: Pick<HandlerContext, 'now'>, id: string): Promise<AgreementDetailDto> {
  const a = await load(deps, id)
  const [lines, suppliers, variants] = await Promise.all([
    deps.t.agreementLines.find({ agreement_id: id }, { orderBy: [['sequence', 'asc']] }),
    supplierNames(deps),
    variantNames(deps),
  ])
  return {
    ...toDto(a, suppliers, today(ctx)),
    lines: lines.map((l) => ({
      id: l.id,
      variantId: l.variant_id,
      variantCode: variants.get(l.variant_id)?.code ?? '',
      variantName: variants.get(l.variant_id)?.name ?? '',
      unitPrice: l.unit_price,
      qtyCommitted: l.qty_committed,
      qtyOrdered: l.qty_ordered,
      usagePercent: usage(l),
    })),
  }
}

function read(input: unknown, withRef: boolean): AgreementInput & { id?: string; version?: number } {
  const r = new InputReader(input)
  const out: Record<string, unknown> = {}
  if (withRef) {
    out.id = r.text('id', { required: true, pattern: ID }) ?? ''
    out.version = r.int('version', { required: true, min: 1 }) ?? 0
  }
  out.supplierId = r.text('supplierId', { required: true, pattern: ID }) ?? ''
  const type = r.text('type', { required: true }) ?? ''
  if (type && type !== 'price' && type !== 'quantity') r.issues.push({ path: 'type', message: __('price veya quantity') })
  out.type = type
  out.validFrom = r.text('validFrom', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
  out.validTo = r.text('validTo', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
  if (out.validFrom && out.validTo && (out.validTo as string) < (out.validFrom as string))
    r.issues.push({ path: 'validTo', message: __('başlangıçtan önce olamaz') })
  const currency = r.text('currencyCode', { pattern: /^[A-Z]{3}$/ })
  if (currency) out.currencyCode = currency
  const notes = r.text('notes', { max: 1000 })
  if (notes) out.notes = notes
  const raw = (input as { lines?: unknown } | null)?.lines
  const lines: Array<Record<string, unknown>> = []
  if (!Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('dizi olmalı') })
  else
    for (const [i, item] of raw.entries()) {
      const l = new InputReader(item)
      const line: Record<string, unknown> = {
        variantId: l.text('variantId', { required: true, pattern: ID }) ?? '',
        unitPrice:
          l.text('unitPrice', { required: true, pattern: PRICE, patternMessage: __('en çok 4 ondalıklı sayı') }) ?? '',
      }
      const committed = l.text('qtyCommitted', { pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') })
      if (committed) line.qtyCommitted = committed
      r.absorb(`lines.${i}`, l)
      lines.push(line)
    }
  out.lines = lines
  r.done()
  return out as unknown as AgreementInput & { id?: string; version?: number }
}

async function build(deps: PurchaseDeps, input: AgreementInput) {
  const issues: InputIssue[] = []
  const supplier = await deps.partners.get(input.supplierId)
  if (!supplier) issues.push({ path: 'supplierId', message: __('tedarikçi bulunamadı') })
  const currency = input.currencyCode ?? supplier?.currencyCode ?? LOCAL_CURRENCY
  if (!(await deps.refs.currencies()).includes(currency))
    issues.push({ path: 'currencyCode', message: __('para birimi tanımlı değil') })
  const variants = new Map((await deps.products.variants()).map((v) => [v.id, v]))
  const seen = new Set<string>()
  const lines: Array<Omit<AgreementLineRow, 'id' | 'company_id' | 'agreement_id' | 'qty_ordered'>> = []
  for (const [i, l] of input.lines.entries()) {
    if (!variants.has(l.variantId)) issues.push({ path: `lines.${i}.variantId`, message: __('ürün bulunamadı') })
    if (seen.has(l.variantId)) issues.push({ path: `lines.${i}.variantId`, message: __('ürün sözleşmede iki kez geçiyor') })
    seen.add(l.variantId)
    if (input.type === 'quantity' && (!l.qtyCommitted || qty(dot(l.qtyCommitted)).isZero()))
      issues.push({ path: `lines.${i}.qtyCommitted`, message: __('miktar sözleşmesinde taahhüt miktarı zorunlu') })
    lines.push({
      sequence: (i + 1) * 10,
      variant_id: l.variantId,
      unit_price: dot(l.unitPrice),
      qty_committed: l.qtyCommitted ? normalizeQty(dot(l.qtyCommitted)) : '0',
    })
  }
  if (!input.lines.length) issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return { lines, currency }
}

async function writeLines(deps: PurchaseDeps, ctx: Ctx, id: string, lines: Awaited<ReturnType<typeof build>>['lines']) {
  await deps.t.agreementLines.delete({ agreement_id: id })
  for (const l of lines)
    await deps.t.agreementLines.insert({
      ...l,
      id: ctx.newId(),
      company_id: ctx.companyId!,
      agreement_id: id,
      qty_ordered: '0',
    })
}

/**
 * Onaylı siparişin sözleşme satırlarına çekilen miktar eklenir (iptalde düşülür); taahhüt aşılırsa
 * uyarı notu ve alıcıya bildirim (iş kuralı 7).
 */
async function draw(deps: PurchaseDeps, ctx: Ctx, o: OrderRow, lines: readonly OrderLineRow[], sign: 1 | -1) {
  if (!o.agreement_id) return
  const a = await deps.t.agreements.findOne({ id: o.agreement_id })
  if (!a) return
  const agreementLines = await deps.t.agreementLines.find({ agreement_id: a.id })
  const warnings: string[] = []
  for (const al of agreementLines) {
    const ordered = lines.filter((l) => l.variant_id === al.variant_id && l.price_source === 'agreement')
    if (!ordered.length) continue
    const delta = ordered.reduce((s, l) => s.add(qty(l.qty_ordered)), qty('0'))
    const before = qty(al.qty_ordered)
    const after = sign > 0 ? before.add(delta) : before.subtract(delta)
    const next = after.isNegative() ? qty('0') : after
    await deps.t.agreementLines.update({ id: al.id }, { qty_ordered: qtyText(next) })
    const committed = qty(al.qty_committed)
    if (sign > 0 && a.type === 'quantity' && !committed.isZero() && next.compare(committed) > 0)
      warnings.push(__('{description}: çekilen {next}, taahhüt {qty_committed}', { description: ordered[0]!.description, next: qtyText(next), qty_committed: al.qty_committed }))
  }
  if (!warnings.length) return
  const text = __('{number} sözleşmesinde taahhüt aşıldı: {warnings}.', { number: a.number, warnings: warnings.join('; ') })
  await ctx.activity.note(AGREEMENT_RESOURCE, a.id, text)
  await ctx.activity.note('purchase.order', o.id, sourceText('Uyarı: {text}', { text }))
  const to = [...new Set([o.buyer_user_id, a.buyer_user_id].filter((x): x is string => !!x))]
  if (to.length)
    await ctx.notifications.notify(to, {
      kind: 'purchase.agreement-overdrawn',
      title: sourceText('{number}: taahhüt aşıldı', { number: a.number }),
      body: text,
      link: orderLink(o.id),
      resource: { type: AGREEMENT_RESOURCE, id: a.id },
    })
}

export function agreementHooks(): OrderHooks {
  return {
    confirmed: (deps, ctx, o, lines) => draw(deps, ctx, o, lines, 1),
    // Kanca iptalden önceki satırla çağrılır: yalnızca onaylanmış (çekilmiş) sipariş geri düşülür.
    async cancelled(deps, ctx, o) {
      if (o.status === 'confirmed') await draw(deps, ctx, o, await deps.t.orderLines.find({ order_id: o.id }), -1)
    },
  }
}

export function agreementQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<{ supplierId?: string; status?: AgreementStatusDto }, AgreementDto[]> = {
    query: ListAgreements,
    access: A_READ,
    async handle(input, ctx) {
      const rows = await deps.t.agreements.find(input?.supplierId ? { supplier_id: input.supplierId } : {}, {
        orderBy: [['valid_to', 'desc']],
      })
      const suppliers = await supplierNames(deps)
      const date = today(ctx)
      return rows.map((a) => toDto(a, suppliers, date)).filter((a) => !input?.status || a.status === input.status)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AgreementDetailDto> = {
    query: GetAgreement,
    access: A_READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    handle: (input, ctx) => detail(deps, ctx, input.id),
  }
  return [list, get]
}

export function agreementCommandHandlers(deps: PurchaseDeps) {
  const ref = (input: unknown) => {
    const r = new InputReader(input)
    const id = r.text('id', { required: true, pattern: ID }) ?? ''
    const version = r.int('version', { required: true, min: 1 }) ?? 0
    r.done()
    return { id, version }
  }

  const create: CommandHandlerRegistration<AgreementInput, AgreementDetailDto> = {
    command: CreateAgreement,
    access: A_MANAGE,
    validate: (input) => read(input, false),
    async handle(input, ctx) {
      const built = await build(deps, input)
      const now = ctx.now().toISOString()
      const row: AgreementRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(AGREEMENT_SEQUENCE.code),
        supplier_id: input.supplierId,
        type: input.type,
        valid_from: input.validFrom,
        valid_to: input.validTo,
        currency_code: built.currency,
        status: 'draft',
        notes: input.notes ?? '',
        buyer_user_id: ctx.principal?.userId ?? null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.agreements.insert(row)
      await writeLines(deps, ctx, row.id, built.lines)
      ctx.audit.resource(AGREEMENT_RESOURCE, row.id)
      return detail(deps, ctx, row.id)
    },
  }

  const update: CommandHandlerRegistration<AgreementInput & { id: string; version: number }, AgreementDetailDto> = {
    command: UpdateAgreement,
    access: A_MANAGE,
    validate: (input) => read(input, true) as AgreementInput & { id: string; version: number },
    async handle(input, ctx) {
      const a = await load(deps, input.id, true)
      if (a.status !== 'draft') throw new DomainError(__('Yalnızca taslak sözleşme düzenlenebilir.'))
      const built = await build(deps, input)
      await deps.t.agreements.updateVersioned({ id: a.id }, input.version, {
        supplier_id: input.supplierId,
        type: input.type,
        valid_from: input.validFrom,
        valid_to: input.validTo,
        currency_code: built.currency,
        notes: input.notes ?? '',
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, a.id, built.lines)
      ctx.audit.resource(AGREEMENT_RESOURCE, a.id)
      return detail(deps, ctx, a.id)
    },
  }

  const activate: CommandHandlerRegistration<{ id: string; version: number }, AgreementDetailDto> = {
    command: ActivateAgreement,
    access: A_MANAGE,
    validate: ref,
    async handle(input, ctx) {
      const a = await load(deps, input.id, true)
      if (a.status !== 'draft') throw new DomainError(__('Yalnızca taslak sözleşme etkinleştirilebilir.'))
      if (a.valid_to < today(ctx)) throw new DomainError(__('Geçerlilik bitişi geçmiş sözleşme etkinleştirilemez.'))
      const overlap = (
        await deps.t.agreements.find({ supplier_id: a.supplier_id, status: 'active', currency_code: a.currency_code })
      ).find((x) => x.valid_from <= a.valid_to && a.valid_from <= x.valid_to)
      if (overlap)
        throw new DomainError(
          __('{number} aynı tedarikçi ve dönem için etkin; önce onu iptal edin ya da tarihleri ayırın.', { number: overlap.number })
        )
      await deps.t.agreements.updateVersioned({ id: a.id }, input.version, {
        status: 'active',
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(AGREEMENT_RESOURCE, a.id, { status: { before: 'draft', after: 'active' } })
      return detail(deps, ctx, a.id)
    },
  }

  const cancel: CommandHandlerRegistration<{ id: string; version: number }, AgreementDetailDto> = {
    command: CancelAgreement,
    access: A_MANAGE,
    validate: ref,
    async handle(input, ctx) {
      const a = await load(deps, input.id, true)
      if (a.status === 'cancelled') throw new DomainError(__('Sözleşme zaten iptal edilmiş.'))
      await deps.t.agreements.updateVersioned({ id: a.id }, input.version, {
        status: 'cancelled',
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(AGREEMENT_RESOURCE, a.id, { status: { before: a.status, after: 'cancelled' } })
      return detail(deps, ctx, a.id)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteAgreement,
    access: A_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const a = await load(deps, input.id, true)
      if (a.status !== 'draft' && a.status !== 'cancelled')
        throw new DomainError(__('Yalnızca taslak veya iptal edilmiş sözleşme silinebilir.'))
      if ((await deps.t.orders.count({ agreement_id: a.id })) > 0)
        throw new DomainError(__('Sözleşmeden sipariş çekilmiş; silinemez.'))
      await deps.t.agreementLines.delete({ agreement_id: a.id })
      await deps.t.agreements.delete({ id: a.id })
      ctx.audit.resource(AGREEMENT_RESOURCE, a.id, { number: { before: a.number } })
    },
  }

  const order: CommandHandlerRegistration<
    { agreementId: string; lines: ReadonlyArray<{ variantId: string; qty: string }> },
    { orderId: string; orderNo: string; warnings: readonly string[] }
  > = {
    command: CreateOrderFromAgreement,
    access: O_CREATE,
    validate(input) {
      const r = new InputReader(input)
      const agreementId = r.text('agreementId', { required: true, pattern: ID }) ?? ''
      const raw = (input as { lines?: unknown } | null)?.lines
      const lines: Array<{ variantId: string; qty: string }> = []
      if (!Array.isArray(raw) || !raw.length) r.issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
      else
        for (const [i, item] of raw.entries()) {
          const l = new InputReader(item)
          const variantId = l.text('variantId', { required: true, pattern: ID }) ?? ''
          const q =
            l.text('qty', { required: true, pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') }) ?? ''
          r.absorb(`lines.${i}`, l)
          lines.push({ variantId, qty: dot(q) })
        }
      r.done()
      return { agreementId, lines }
    },
    async handle(input, ctx) {
      const a = await load(deps, input.agreementId)
      const date = today(ctx)
      const status = statusOf(a, date)
      // İş kuralı 7: süresi dolan sözleşmeden sipariş çekilemez.
      if (status === 'expired')
        throw new DomainError(__('{number} sözleşmesinin süresi {valid_to} tarihinde doldu; sipariş çekilemez.', { number: a.number, valid_to: a.valid_to }))
      if (status !== 'active') throw new DomainError(__('Yalnızca etkin sözleşmeden sipariş çekilir.'))
      if (a.valid_from > date) throw new DomainError(__('{number} sözleşmesi {valid_from} tarihinde başlıyor.', { number: a.number, valid_from: a.valid_from }))
      const lines = new Map((await deps.t.agreementLines.find({ agreement_id: a.id })).map((l) => [l.variant_id, l]))
      const issues: InputIssue[] = []
      const warnings: string[] = []
      const variants = await variantNames(deps)
      for (const [i, l] of input.lines.entries()) {
        const al = lines.get(l.variantId)
        if (!al) {
          issues.push({ path: `lines.${i}.variantId`, message: __('ürün sözleşmede yok') })
          continue
        }
        const committed = qty(al.qty_committed)
        if (a.type === 'quantity' && !committed.isZero() && qty(al.qty_ordered).add(qty(l.qty)).compare(committed) > 0)
          warnings.push(
            __('{name}: taahhüt {qty_committed}, çekilen {qty_ordered}, istenen {qty}', { name: variants.get(l.variantId)?.name ?? '', qty_committed: al.qty_committed, qty_ordered: al.qty_ordered, qty: normalizeQty(l.qty) })
          )
      }
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const orderId = await createOrder(
        deps,
        ctx,
        {
          supplierId: a.supplier_id,
          orderDate: date,
          currencyCode: a.currency_code,
          ...(ctx.principal?.userId ? { buyerUserId: ctx.principal.userId } : {}),
          notesInternal: sourceText('Çerçeve sözleşme {number}', { number: a.number }),
          lines: input.lines.map((l) => ({ variantId: l.variantId, qty: l.qty })),
        },
        { agreementId: a.id }
      )
      const o = (await deps.t.orders.findOne({ id: orderId }))!
      await ctx.activity.note(AGREEMENT_RESOURCE, a.id, sourceText('{number} taslak siparişi çekildi.', { number: o.number }))
      if (warnings.length)
        await ctx.activity.note('purchase.order', o.id, sourceText('Uyarı: taahhüt aşılacak ({warnings}).', { warnings: warnings.join('; ') }))
      return { orderId, orderNo: o.number, warnings }
    },
  }

  return [create, update, activate, cancel, remove, order]
}
