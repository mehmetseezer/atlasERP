/**
 * Satış teklifi (Modül Kitapçığı sales, "Durum makinesi · Teklif"): taslak → gönderildi →
 * kazanıldı / kaybedildi; süresi dolan açık teklif `expired` görünür. Teklif onaylanınca
 * sipariş açılır, opsiyonel satırlardan yalnızca seçilenler aktarılır (iş kuralı 13).
 */
import { Money, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  draftNumber,
  ID,
  InputReader,
  issueNumber,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type TableFilter,
} from '@atlas/sdk'
import {
  ConfirmQuotation,
  CreateQuotation,
  DeleteQuotation,
  GetQuotation,
  ListQuotations,
  MarkQuotationLost,
  MarkQuotationWon,
  QuotationLostV1,
  QuotationRevisedV1,
  QuotationSentV1,
  QuotationWonV1,
  ReviseQuotation,
  SaveQuotationLines,
  SendQuotation,
  UpdateQuotation,
  PageQuotations,
  type ListFilter,
  type QuotationDetailDto,
  type QuotationDto,
  type QuotationInput,
  type QuotationListDto,
  type SalesLineInput,
} from '../contracts/index.ts'
import { QUOTATION_ACTIONS, quotationState } from '../domain/sales.ts'
import {
  QUOTATION_RESOURCE,
  QUOTATION_SEQUENCE,
  ORDER_RESOURCE,
  Q_CONFIRM,
  Q_CREATE,
  Q_DELETE,
  Q_READ,
  Q_SEND,
  Q_UPDATE,
  type SalesDeps,
} from './deps.ts'
import {
  DATE,
  addDays,
  assertStatus,
  assertVisible,
  customerNames,
  documentScope,
  readHeader,
  resolveHeader,
  today,
  toLineDto,
  toTotals,
  totalsPatch,
  variantCodes,
  documentRule,
  customerSearch,
} from './documents.ts'
import { buildLines, readLines, type BuiltLine } from './lines.ts'
import type { LineRow, OrderLineRow, QuotationRow } from './rows.ts'
import { customerTermsRow, loadSettings } from './setup.ts'

type Ctx = Omit<HandlerContext, 'publish'>
type Names = ReadonlyMap<string, { code: string; name: string }>

export function toQuotation(q: QuotationRow, names: Names, day: string): QuotationDto {
  const c = names.get(q.customer_id)
  return {
    id: q.id,
    number: q.number,
    revision: q.revision,
    status: quotationState(q.status, q.valid_until, day),
    customerId: q.customer_id,
    customerCode: c?.code ?? '',
    customerName: c?.name ?? '',
    contactPersonId: q.contact_person_id,
    invoiceAddressId: q.invoice_address_id,
    deliveryAddressId: q.delivery_address_id,
    documentDate: q.document_date,
    validUntil: q.valid_until,
    currencyCode: q.currency_code,
    rate: q.rate,
    pricelistId: q.pricelist_id,
    paymentTermId: q.payment_term_id,
    incoterm: q.incoterm,
    salesRepUserId: q.sales_rep_user_id,
    totals: toTotals(q),
    notesCustomer: q.notes_customer,
    notesInternal: q.notes_internal,
    lostReasonId: q.lost_reason_id,
    lostNote: q.lost_note,
    orderId: q.order_id,
    proformaNo: q.proforma_no,
    source: q.source,
    sentAt: q.sent_at,
    followUpDate: q.follow_up_date,
    followUpNote: q.follow_up_note,
    version: q.version,
    createdAt: q.created_at,
  }
}

const notFound = () => new NotFoundError(__('Teklif bulunamadı.'))

async function load(deps: SalesDeps, ctx: Ctx, id: string, lock = false): Promise<QuotationRow> {
  const row = lock ? await deps.t.quotations.lockForUpdate({ id }) : await deps.t.quotations.findOne({ id })
  if (!row) throw notFound()
  return assertVisible(ctx, deps.t, row, 'teklif')
}

export async function quotationDetail(deps: SalesDeps, ctx: Ctx, id: string): Promise<QuotationDetailDto> {
  const q = await load(deps, ctx, id)
  const [lines, codes, names] = await Promise.all([
    deps.t.quotationLines.find({ document_id: id }, { orderBy: [['sequence', 'asc']] }),
    variantCodes(deps),
    customerNames(deps),
  ])
  const day = today(ctx)
  const revisions = (await revisionsOf(deps, q)).map((r) => ({
    id: r.id,
    revision: r.revision,
    status: quotationState(r.status, r.valid_until, day),
    documentDate: r.document_date,
    total: r.total,
    currencyCode: r.currency_code,
  }))
  return { ...toQuotation(q, names, day), revisions, lines: lines.map((l) => toLineDto(l, codes)) }
}

/** Teklifin bütün sürümleri; numarasız taslak hiç gönderilmediği için tek sürümdür. */
const revisionsOf = async (deps: SalesDeps, q: QuotationRow): Promise<QuotationRow[]> =>
  q.revision === 1 && q.status !== 'superseded'
    ? [q]
    : deps.t.quotations.find({ number: q.number }, { orderBy: [['revision', 'asc']] })

/** Açık teklif (taslak/gönderildi ve süresi dolmamış) mı; değilse işlem reddedilir. */
function assertOpen(q: QuotationRow, day: string, action: keyof typeof QUOTATION_ACTIONS, message: string) {
  const state = quotationState(q.status, q.valid_until, day)
  if (state === 'expired') throw new ValidationError(__('Teklifin geçerlilik süresi doldu; revize ederek yenileyin.'), [])
  assertStatus(QUOTATION_ACTIONS[action], state, message)
}

function readQuotation(input: unknown): QuotationInput {
  const r = new InputReader(input)
  const header = readHeader(r)
  const validUntil = r.text('validUntil', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const source = r.text('source', { max: 40 })
  const lines = readLines(r, (input as { lines?: unknown } | null)?.lines)
  r.done()
  return {
    ...header,
    ...(validUntil ? { validUntil } : {}),
    ...(source ? { source } : {}),
    ...(lines.length ? { lines } : {}),
  }
}

async function computeLines(
  deps: SalesDeps,
  ctx: HandlerContext,
  header: { customer_id: string; currency_code: string; document_date: string; pricelist_id: string | null },
  customer: Awaited<ReturnType<typeof resolveHeader>>['customer'],
  lines: readonly SalesLineInput[]
) {
  const [settings, terms] = await Promise.all([loadSettings(deps), customerTermsRow(deps, header.customer_id)])
  const pricelistIds = [terms?.pricelist_id, header.pricelist_id].filter((x): x is string => !!x)
  return buildLines(
    deps,
    ctx,
    {
      customer,
      currency: header.currency_code,
      date: header.document_date,
      pricelistIds: [...new Set(pricelistIds)],
      discountLevels: settings.discount_levels,
    },
    lines
  )
}

async function writeLines(
  deps: SalesDeps,
  ctx: HandlerContext,
  documentId: string,
  lines: readonly BuiltLine[]
): Promise<void> {
  await deps.t.quotationLines.delete({ document_id: documentId })
  for (const l of lines)
    await deps.t.quotationLines.insert({
      ...l.row,
      id: ctx.newId(),
      company_id: ctx.companyId!,
      document_id: documentId,
    })
}

/**
 * `quotationState` kuralının süzgeci: geçerliliği dolan taslak ve gönderilmiş teklif "süresi doldu" sayılır. `follow_up`
 * durum değildir: takip günü gelmiş, yanıt bekleyen teklifler.
 */
function inState(status: string, day: string): Array<TableFilter<QuotationRow>> {
  const open = ['draft', 'sent'] as const
  if (status === 'follow_up') return [{ status: 'sent', valid_until: { from: day }, follow_up_date: { from: '0', before: addDays(day, 1) } }]
  if (status === 'expired') return [{ status: 'expired' }, { status: { in: open }, valid_until: { from: '0', before: day } }]
  if (status === 'draft' || status === 'sent') return [{ status, valid_until: '' }, { status, valid_until: { from: day } }]
  return [{ status: status as QuotationRow['status'] }]
}

export function quotationQueryHandlers(deps: SalesDeps) {
  const list: QueryHandlerRegistration<ListFilter & { source?: string }, QuotationDto[]> = {
    query: ListQuotations,
    access: Q_READ,
    async handle(input, ctx) {
      const [rows, names, scope] = await Promise.all([
        deps.t.quotations.find({ ...(input?.customerId ? { customer_id: input.customerId } : {}), ...(input?.source ? { source: input.source } : {}) }, {
          orderBy: [
            ['document_date', 'desc'],
            ['number', 'desc'],
          ],
        }),
        customerNames(deps),
        documentScope(ctx, deps.t),
      ])
      const day = today(ctx)
      return rows
        .filter(scope)
        .map((q) => toQuotation(q, names, day))
        .filter((q) => !input?.status || q.status === input.status)
    },
  }
  const page: QueryHandlerRegistration<{ status?: string } & { grid: PageRequest }, PageResult<QuotationListDto>> = {
    query: PageQuotations,
    access: Q_READ,
    async handle(input, ctx) {
      const day = today(ctx)
      const found = await tablePage<QuotationRow>(
        deps.t.quotations,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(QUOTATION_RESOURCE) } }], open: [...inState('draft', day), ...inState('sent', day)] },
          anyOf: [await documentRule(ctx, deps.t), ...(input.status ? [inState(input.status, day)] : [])],
          orderBy: [
            ['document_date', 'desc'],
            ['number', 'desc'],
          ],
        },
        readPageRequest(new InputReader(input)),
        { number: 'number', ...customerSearch(deps) }
      )
      const [names, users] = await Promise.all([customerNames(deps, found.rows.map((q) => q.customer_id)), deps.refs.users()])
      const rep = new Map(users.map((u) => [u.id, u.name]))
      return { ...found, rows: found.rows.map((q) => ({ ...toQuotation(q, names, day), salesRepName: rep.get(q.sales_rep_user_id ?? '') ?? '' })) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, QuotationDetailDto> = {
    query: GetQuotation,
    access: Q_READ,
    handle: (input, ctx) => quotationDetail(deps, ctx, input.id),
  }
  return [list, page, get]
}

const idVersion = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  return { r, id, version }
}

/** Teklif numarası taslaktan çıkarken verilir (gönderme, kazanma ya da siparişe çevirme). */
const numbered = async (ctx: HandlerContext, q: QuotationRow): Promise<QuotationRow> => ({
  ...q,
  number: await issueNumber(q.number, () => ctx.sequences.next(QUOTATION_SEQUENCE.code)),
})

/** Teklifi "gönderildi" yapar ve taslaksa numarasını verir. */
export async function markSent(deps: SalesDeps, ctx: HandlerContext, id: string, version: number): Promise<QuotationDetailDto> {
  const row = await load(deps, ctx, id, true)
  assertOpen(row, today(ctx), 'send', __('Yalnızca açık teklif gönderilebilir.'))
  const q = await numbered(ctx, row)
  if ((await deps.t.quotationLines.count({ document_id: q.id, type: 'product' })) === 0)
    throw new ValidationError(__('Ürün satırı olmayan teklif gönderilemez.'), [])
  const day = today(ctx)
  const next = addDays(day, (await loadSettings(deps)).follow_up_days)
  await deps.t.quotations.updateVersioned({ id: q.id }, version, {
    number: q.number,
    status: 'sent',
    sent_at: ctx.now().toISOString(),
    // İleri tarihli takip planı korunur; yoksa ayardaki gün sonra, geçerliliği dolmadan aranır.
    ...(q.follow_up_date > day ? {} : { follow_up_date: next < q.valid_until ? next : q.valid_until }),
    updated_at: ctx.now().toISOString(),
  })
  ctx.publish(QuotationSentV1, {
    quotationId: q.id,
    number: q.number,
    customerId: q.customer_id,
    total: q.total,
    currencyCode: q.currency_code,
    opportunityRef: q.source || null,
  })
  ctx.audit.resource(QUOTATION_RESOURCE, q.id, { status: { before: q.status, after: 'sent' } })
  return quotationDetail(deps, ctx, q.id)
}

export async function createQuotation(deps: SalesDeps, ctx: HandlerContext, input: QuotationInput): Promise<QuotationDetailDto> {
  const terms = await customerTermsRow(deps, input.customerId)
  const { header, customer } = await resolveHeader(deps, ctx, input, terms?.pricelist_id ?? null, ctx.principal?.kind === 'user' ? ctx.principal.userId : null)
  const settings = await loadSettings(deps)
  const validUntil = input.validUntil ?? addDays(header.document_date, settings.quotation_validity_days)
  if (validUntil < header.document_date)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'validUntil', message: __('teklif tarihinden önce olamaz') }])
  const built = await computeLines(deps, ctx, header, customer, input.lines ?? [])
  if (built.issues.length) throw new ValidationError(__('Geçersiz girdi'), built.issues)
  const id = ctx.newId()
  const now = ctx.now().toISOString()
  const row: QuotationRow = {
    id,
    company_id: ctx.companyId!,
    number: draftNumber(id),
    revision: 1,
    revised_from_id: null,
    status: 'draft',
    ...header,
    valid_until: validUntil,
    ...totalsPatch(built.totals, header.currency_code, header.rate),
    lost_reason_id: null,
    lost_note: '',
    order_id: null,
    proforma_no: '',
    source: input.source ?? '',
    sent_at: '',
    follow_up_date: '',
    follow_up_note: '',
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.quotations.insert(row)
  await writeLines(deps, ctx, row.id, built.lines)
  ctx.audit.resource(QUOTATION_RESOURCE, row.id)
  return quotationDetail(deps, ctx, row.id)
}

export function quotationCommandHandlers(deps: SalesDeps) {
  const create: CommandHandlerRegistration<QuotationInput, QuotationDetailDto> = {
    command: CreateQuotation,
    access: Q_CREATE,
    validate: readQuotation,
    handle: (input, ctx) => createQuotation(deps, ctx, input),
  }

  const update: CommandHandlerRegistration<QuotationInput & { id: string; version: number }, QuotationDetailDto> = {
    command: UpdateQuotation,
    access: Q_UPDATE,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { ...readQuotation(input), id, version }
    },
    async handle(input, ctx) {
      const before = await load(deps, ctx, input.id, true)
      assertOpen(before, today(ctx), 'edit', __('Yalnızca taslak veya gönderilmiş teklif düzenlenebilir.'))
      const terms = await customerTermsRow(deps, input.customerId)
      const { header, customer } = await resolveHeader(deps, ctx, input, terms?.pricelist_id ?? null)
      const validUntil = input.validUntil ?? before.valid_until
      if (validUntil < header.document_date)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'validUntil', message: __('teklif tarihinden önce olamaz') }])
      // Başlık değişince (müşteri, para birimi, tarih, liste) satırlar baştan hesaplanır.
      const current = await deps.t.quotationLines.find({ document_id: before.id }, { orderBy: [['sequence', 'asc']] })
      const built = await computeLines(deps, ctx, header, customer, current.map((l) => lineInput(l, header.customer_id !== before.customer_id)))
      if (built.issues.length)
        throw new ValidationError(__('Satırlar yeni başlıkla hesaplanamadı; satırları düzeltin.'), built.issues)
      await deps.t.quotations.updateVersioned({ id: before.id }, input.version, {
        ...header,
        valid_until: validUntil,
        ...totalsPatch(built.totals, header.currency_code, header.rate),
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, before.id, built.lines)
      ctx.audit.resource(QUOTATION_RESOURCE, before.id)
      return quotationDetail(deps, ctx, before.id)
    },
  }

  const saveLines: CommandHandlerRegistration<
    { id: string; version: number; lines: SalesLineInput[] },
    QuotationDetailDto
  > = {
    command: SaveQuotationLines,
    access: Q_UPDATE,
    validate(input) {
      const { r, id, version } = idVersion(input)
      const lines = readLines(r, (input as { lines?: unknown } | null)?.lines)
      r.done()
      return { id, version, lines }
    },
    async handle(input, ctx) {
      const q = await load(deps, ctx, input.id, true)
      assertOpen(q, today(ctx), 'edit', __('Yalnızca taslak veya gönderilmiş teklifin satırları değişebilir.'))
      const customer = await deps.partners.get(q.customer_id)
      if (!customer) throw new ValidationError(__('Teklifin carisi bulunamadı.'), [])
      const built = await computeLines(deps, ctx, q, customer, input.lines)
      if (built.issues.length) throw new ValidationError(__('Geçersiz girdi'), built.issues)
      await deps.t.quotations.updateVersioned({ id: q.id }, input.version, {
        ...totalsPatch(built.totals, q.currency_code, q.rate),
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, q.id, built.lines)
      ctx.audit.resource(QUOTATION_RESOURCE, q.id, { lines: { after: built.lines.length } })
      return quotationDetail(deps, ctx, q.id)
    },
  }

  const send: CommandHandlerRegistration<{ id: string; version: number }, QuotationDetailDto> = {
    command: SendQuotation,
    access: Q_SEND,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { id, version }
    },
    handle: (input, ctx) => markSent(deps, ctx, input.id, input.version),
  }

  const revise: CommandHandlerRegistration<{ id: string; version: number }, QuotationDetailDto> = {
    command: ReviseQuotation,
    access: Q_UPDATE,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const old = await load(deps, ctx, input.id, true)
      const day = today(ctx)
      assertStatus(
        QUOTATION_ACTIONS.revise,
        quotationState(old.status, old.valid_until, day),
        __('Yalnızca gönderilmiş ya da süresi dolmuş teklif revize edilebilir.')
      )
      const now = ctx.now().toISOString()
      const settings = await loadSettings(deps)
      // Müşteriye hiç gönderilmeden süresi dolan taslak da numara alır: sürümler numarayla bağlanır.
      const { number } = await numbered(ctx, old)
      await deps.t.quotations.updateVersioned({ id: old.id }, input.version, { number, status: 'superseded', updated_at: now })
      const id = ctx.newId()
      await deps.t.quotations.insert({
        ...old,
        id,
        number,
        revision: old.revision + 1,
        revised_from_id: old.id,
        status: 'draft',
        valid_until: addDays(day, settings.quotation_validity_days),
        proforma_no: '',
        sent_at: '',
        follow_up_date: '',
        follow_up_note: '',
        version: 1,
        created_at: now,
        updated_at: now,
      })
      // Satırlar müşteriye verilen fiyatla aynen gelir; düzenlenince yeniden hesaplanır.
      for (const l of await deps.t.quotationLines.find({ document_id: old.id }, { orderBy: [['sequence', 'asc']] }))
        await deps.t.quotationLines.insert({ ...l, id: ctx.newId(), document_id: id })
      ctx.publish(QuotationRevisedV1, { quotationId: id, previousId: old.id, revision: old.revision + 1, opportunityRef: old.source || null })
      ctx.audit.resource(QUOTATION_RESOURCE, old.id, { status: { before: old.status, after: 'superseded' } })
      ctx.audit.resource(QUOTATION_RESOURCE, id, { revision: { before: old.revision, after: old.revision + 1 } })
      return quotationDetail(deps, ctx, id)
    },
  }

  const won: CommandHandlerRegistration<{ id: string; version: number }, QuotationDetailDto> = {
    command: MarkQuotationWon,
    access: Q_CONFIRM,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const row = await load(deps, ctx, input.id, true)
      assertOpen(row, today(ctx), 'won', __('Yalnızca açık teklif kazanıldı olarak işaretlenebilir.'))
      const q = await numbered(ctx, row)
      await deps.t.quotations.updateVersioned({ id: q.id }, input.version, {
        number: q.number,
        status: 'won',
        updated_at: ctx.now().toISOString(),
      })
      ctx.publish(QuotationWonV1, { quotationId: q.id, customerId: q.customer_id, orderId: null, opportunityRef: q.source || null })
      ctx.audit.resource(QUOTATION_RESOURCE, q.id, { status: { before: q.status, after: 'won' } })
      return quotationDetail(deps, ctx, q.id)
    },
  }

  const lost: CommandHandlerRegistration<
    { id: string; version: number; reasonId: string; note?: string },
    QuotationDetailDto
  > = {
    command: MarkQuotationLost,
    access: Q_UPDATE,
    validate(input) {
      const { r, id, version } = idVersion(input)
      const reasonId = r.text('reasonId', { required: true, pattern: ID }) ?? ''
      const note = r.text('note', { max: 500 })
      r.done()
      return { id, version, reasonId, ...(note ? { note } : {}) }
    },
    async handle(input, ctx) {
      const q = await load(deps, ctx, input.id, true)
      assertOpen(q, today(ctx), 'lost', __('Yalnızca açık teklif kaybedildi olarak işaretlenebilir.'))
      const reason = await deps.t.lostReasons.findOne({ id: input.reasonId })
      if (!reason || !reason.is_active)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'reasonId', message: __('kayıp nedeni bulunamadı') }])
      await deps.t.quotations.updateVersioned({ id: q.id }, input.version, {
        status: 'lost',
        lost_reason_id: reason.id,
        lost_note: input.note ?? '',
        updated_at: ctx.now().toISOString(),
      })
      ctx.publish(QuotationLostV1, {
        quotationId: q.id,
        customerId: q.customer_id,
        reasonId: reason.id,
        opportunityRef: q.source || null,
      })
      ctx.audit.resource(QUOTATION_RESOURCE, q.id, {
        status: { before: q.status, after: 'lost' },
        reason: { after: reason.name },
      })
      return quotationDetail(deps, ctx, q.id)
    },
  }

  const confirm: CommandHandlerRegistration<
    { id: string; version: number; optionalLineIds?: string[]; customerPoNo?: string; requestedDate?: string },
    { orderId: string; orderNumber: string }
  > = {
    command: ConfirmQuotation,
    access: Q_CONFIRM,
    validate(input) {
      const { r, id, version } = idVersion(input)
      const optionalLineIds = r.list('optionalLineIds', { pattern: ID, max: 200 })
      const customerPoNo = r.text('customerPoNo', { max: 60 })
      const requestedDate = r.text('requestedDate', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      r.done()
      return { id, version, optionalLineIds, ...(customerPoNo ? { customerPoNo } : {}), ...(requestedDate ? { requestedDate } : {}) }
    },
    async handle(input, ctx) {
      const row = await load(deps, ctx, input.id, true)
      assertOpen(row, today(ctx), 'confirm', __('Yalnızca açık teklif siparişe çevrilebilir.'))
      if (row.order_id) throw new ValidationError(__('Bu tekliften sipariş zaten açıldı.'), [])
      const q = await numbered(ctx, row)
      const lines = await deps.t.quotationLines.find({ document_id: q.id }, { orderBy: [['sequence', 'asc']] })
      const chosen = new Set(input.optionalLineIds ?? [])
      const unknown = [...chosen].filter((id) => !lines.some((l) => l.id === id && l.is_optional === 1))
      if (unknown.length)
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'optionalLineIds', message: __('teklifin opsiyonel satırı değil') },
        ])
      const kept = lines.filter((l) => l.is_optional === 0 || chosen.has(l.id))
      if (!kept.some((l) => l.type === 'product'))
        throw new ValidationError(__('Ürün satırı olmayan teklif siparişe çevrilemez.'), [])
      const settings = await loadSettings(deps)
      const terms = await customerTermsRow(deps, q.customer_id)
      const now = ctx.now().toISOString()
      const orderId = ctx.newId()
      const orderNumber = draftNumber(orderId)
      // Seçilen satırlar teklifteki fiyat ve vergiyle aynen aktarılır; toplam yeniden toplanır.
      const sum = (key: 'line_subtotal' | 'line_discount' | 'line_tax' | 'line_withholding' | 'line_total') =>
        kept
          .filter((l) => l.type === 'product')
          .reduce((s, l) => s.add(Money.parse(l[key], q.currency_code)), Money.zero(q.currency_code))
      const totals = {
        subtotal: sum('line_subtotal'),
        discount: sum('line_discount'),
        tax: sum('line_tax'),
        withheld: sum('line_withholding'),
        total: sum('line_total'),
      }
      await deps.t.orders.insert({
        id: orderId,
        company_id: ctx.companyId!,
        number: orderNumber,
        status: 'draft',
        quotation_id: q.id,
        customer_id: q.customer_id,
        contact_person_id: q.contact_person_id,
        invoice_address_id: q.invoice_address_id,
        delivery_address_id: q.delivery_address_id,
        document_date: today(ctx),
        currency_code: q.currency_code,
        rate: q.rate,
        pricelist_id: q.pricelist_id,
        payment_term_id: q.payment_term_id,
        incoterm: q.incoterm,
        sales_rep_user_id: q.sales_rep_user_id,
        team_id: q.team_id,
        customer_po_no: input.customerPoNo ?? '',
        customer_po_date: '',
        requested_date: input.requestedDate ?? '',
        committed_date: '',
        warehouse_id: null,
        invoice_policy: terms?.invoice_policy ?? settings.default_invoice_policy,
        delivery_status: 'none',
        invoice_status: 'none',
        credit_check_result: '',
        hold_reason: '',
        ...totalsPatch(totals, q.currency_code, q.rate),
        notes_customer: q.notes_customer,
        notes_internal: q.notes_internal,
        confirmed_at: '',
        approval_request_id: null,
        approval_reason: '',
        credit_total: '',
        proforma_no: '',
        submitted_at: '',
        submitted_by: null,
        version: 1,
        created_at: now,
        updated_at: now,
      })
      for (const [i, l] of kept.entries()) {
        const row: OrderLineRow = {
          ...l,
          id: ctx.newId(),
          document_id: orderId,
          sequence: (i + 1) * 10,
          is_optional: 0,
          qty_delivered: '0',
          qty_invoiced: '0',
          qty_returned: '0',
          qty_waived: '0',
          requested_date: '',
          cost_snapshot: null,
        }
        await deps.t.orderLines.insert(row)
      }
      await deps.t.quotations.updateVersioned({ id: q.id }, input.version, {
        number: q.number,
        status: 'won',
        order_id: orderId,
        updated_at: now,
      })
      // Kazanıldığı daha önce duyurulmuş teklif ikinci kez kazanılmaz.
      if (q.status !== 'won') ctx.publish(QuotationWonV1, { quotationId: q.id, customerId: q.customer_id, orderId, opportunityRef: q.source || null })
      ctx.audit.resource(QUOTATION_RESOURCE, q.id, {
        status: { before: q.status, after: 'won' },
        order: { after: orderNumber },
      })
      ctx.audit.resource(ORDER_RESOURCE, orderId, { quotation: { after: q.number } })
      return { orderId, orderNumber }
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteQuotation,
    access: Q_DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const q = await load(deps, ctx, input.id, true)
      if (q.status !== 'draft')
        throw new ValidationError(__('Yalnızca taslak teklif silinebilir; diğerlerini kaybedildi olarak kapatın.'), [])
      await deps.t.quotationLines.delete({ document_id: q.id })
      await deps.t.quotations.delete({ id: q.id })
      // Vazgeçilen revizyonun önceki sürümü yeniden geçerli teklif olur.
      if (q.revised_from_id) {
        await deps.t.quotations.update({ id: q.revised_from_id }, { status: 'sent', updated_at: ctx.now().toISOString() })
        ctx.publish(QuotationRevisedV1, { quotationId: q.revised_from_id, previousId: q.id, revision: q.revision - 1, opportunityRef: q.source || null })
        ctx.audit.resource(QUOTATION_RESOURCE, q.revised_from_id, { status: { before: 'superseded', after: 'sent' } })
      }
      ctx.audit.resource(QUOTATION_RESOURCE, q.id, { number: { before: q.number } })
    },
  }

  return [create, update, saveLines, send, revise, won, lost, confirm, remove]
}

/** Kayıtlı satırı yeniden hesaplama girdisine çevirir (başlık değişince). */
export function lineInput(l: LineRow, customerChanged = false): SalesLineInput {
  // Anlaşmadan gelen iskonto yeniden aranır; müşteri değişince iskontosuz satır da yeni müşterinin anlaşmasını alır.
  const undiscounted = [l.discount1, l.discount2, l.discount3].every((d) => Number(d) === 0)
  const search = l.type === 'product' && (l.agreement_codes !== '' || (customerChanged && undiscounted))
  return {
    type: l.type,
    ...(l.variant_id ? { variantId: l.variant_id } : {}),
    description: l.description,
    ...(l.type === 'product' ? { qty: l.qty, unitPrice: l.unit_price } : {}),
    ...(l.uom_code ? { uomCode: l.uom_code } : {}),
    ...(search ? {} : { discount1: l.discount1, discount2: l.discount2, discount3: l.discount3 }),
    ...(l.is_optional ? { isOptional: true } : {}),
  }
}
