/**
 * Kaynak olaydan fiş (Modül Kitapçığı accounting, iş kuralları 4–7). Her olay bir kez kaydedilir: fişi oluşan
 * `posted`, oluşamayan gerekçesiyle `failed`, fiş gerektirmeyen ya da kullanıcının kapsam dışı bıraktığı
 * `skipped`. Hesaplar ve dönem yazmadan önce denetlenir; fiş ya bütünüyle oluşur ya hiç oluşmaz.
 */
import { AuthorizationError, ConflictError, DomainError, Money, NotFoundError, sourceText, translated } from '@atlas/kernel'
import {
  defineCommand,
  ID,
  localDate,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  GetPostingEvent,
  ListPostingEvents,
  ReprocessPostingEvents,
  SkipPostingEvent,
  PagePostingEvents,
  type PostingEventDto,
  type PostingStatusDto,
  type ReprocessResultDto,
} from '../contracts/index.ts'
import { LOCAL_CURRENCY } from '../domain/entry.ts'
import {
  ASSET_DISPOSED,
  ASSET_REVALUED,
  EXPENSE_APPROVED,
  DEPRECIATION_POSTED,
  INSTRUMENT_SLIP_POSTED,
  PAYROLL_POSTED,
  STOCK_VALUED,
  SEVERANCE_PROVISION_POSTED,
  TERMINATION_CALCULATED,
  roleInfo,
  rolesOf,
  selectRule,
  withAncestors,
  type AccountRole,
} from '../domain/mapping.ts'
import { toLocal, type DraftLine } from '../domain/posting.ts'
import { accountIssue } from './accounts.ts'
import {
  ENTRY_RESOURCE,
  ENTRY_SEQUENCE,
  POSTING_RESOURCE,
  readId,
  readRef,
  validator,
  type AccountingDeps,
  type Ref,
} from './deps.ts'
import { publishPosted, sums, writeLines, writeReversal, type NewLine } from './entries.ts'
import { loadDefaultRules, toRule } from './mapping.ts'
import { eventPeriodIssue, findPeriod } from './periods.ts'
import type { PartnerRef, ProductRef } from './ports/catalog.ts'
import { sourceModule, type ReadSourceEvent, type SourceEventDocument } from './ports/source-documents.ts'
import type { AccountRow, CostCenterRow, EntryRow, PeriodRow, PostingLogRow } from './rows.ts'
import { centerCodesOf, draftOf, partnersOf, variantsOf, type EntryDraft, type PostedDocument } from './source-events.ts'

const READ = { permission: 'accounting.entry.read' } as const
const MANAGE = { permission: 'accounting.mapping.manage' } as const

/** Yalnızca olay tüketicisi (sistem) çağırır; sözleşmede yer almaz. */
export const RecordSourceEvent = defineCommand<
  { eventId: string; eventType: string; occurredAt: string; actorId: string | null; payload: unknown },
  void
>('accounting.record-source-event.v1')

type Outcome =
  | { readonly status: 'posted'; readonly entryId: string }
  | { readonly status: 'failed' | 'skipped'; readonly error: string }

/** Satırın carisi: satırda verilmişse o, yoksa belgenin carisi */
type LinePartner = (line: DraftLine) => PartnerRef | undefined

/** Kendi olayının rolleri yüklendikten sonra eklenen roller; ilk kullanıldıkları fişte varsayılan kuralları gelir. */
const ADDED_ROLES: readonly AccountRole[] = ['purchase_service_cost', 'stock_maintenance', 'stock_landed_cost', 'asset_revaluation', 'payroll_severance_provision', 'fx_gain', 'fx_loss']

type SourceEvent = Pick<PostingLogRow, 'event_type' | 'occurred_at' | 'actor_id'> & { readonly doc: SourceEventDocument }

const toEvent = (r: PostingLogRow): PostingEventDto => ({
  id: r.id,
  eventId: r.event_id,
  eventType: r.event_type,
  occurredAt: r.occurred_at,
  source: { module: r.source_module, type: r.source_type, id: r.source_id, no: r.source_no },
  date: r.document_date,
  status: r.status,
  error: r.error,
  entryId: r.entry_id,
  attempts: r.attempts,
  version: r.version,
})

// --- Fiş oluşturma ------------------------------------------------------------------------------

/** Satırların hesaplarını kurallardan bulur; bulunamayan her rol için bir sorun döner. */
async function resolveAccounts(
  deps: AccountingDeps,
  event: SourceEvent,
  draft: EntryDraft,
  partnerOf: LinePartner,
  products: ReadonlyMap<string, ProductRef>,
  period: PeriodRow
): Promise<{ accounts: AccountRow[]; problems: string[] }> {
  const costSet = (await deps.t.years.findOne({ id: period.fiscal_year_id }))!.cost_set
  const byId = new Map((await deps.t.accounts.find({})).map((a) => [a.id, a]))
  const rules = (await deps.t.rules.find({ is_active: 1 })).map((r) => ({
    ...toRule(r, byId.get(r.account_id)!.code),
    account: byId.get(r.account_id)!,
  }))
  const groups = draft.lines.some((l) => partnerOf(l)?.groupId) ? await deps.partners.groups() : []
  const tree = draft.lines.some((l) => l.variantId) ? await deps.products.categories() : []
  const centers = draft.lines.some((l) => l.costCenterId)
    ? (await deps.t.costCenters.find({})).map((c) => ({ id: c.id, parentId: c.parent_id }))
    : []

  const accounts: AccountRow[] = []
  const problems = new Set<string>()
  for (const l of draft.lines) {
    const partner = partnerOf(l)
    const path = l.variantId ? withAncestors(products.get(l.variantId)?.categoryId ?? null, tree) : []
    const rule = selectRule(rules, {
      eventType: event.event_type,
      role: l.role,
      costSet,
      currencyCode: draft.currencyCode,
      partnerGroups: partner?.groupId ? withAncestors(partner.groupId, groups) : [],
      categories: path,
      costCenters: withAncestors(l.costCenterId ?? null, centers),
      taxId: l.taxId ?? null,
    })
    const { label } = roleInfo(l.role)
    if (!rule) {
      const category = tree.find((c) => c.id === path[0])?.name
      problems.add(sourceText('"{label}" için hesap belirleme kuralı yok{category}', { label, category: category ? sourceText(' (ürün kategorisi: {category})', { category }) : '' }))
      continue
    }
    const a = rule.account
    const issue =
      accountIssue(a, costSet) ??
      (a.currency_code && a.currency_code !== draft.currencyCode
        ? sourceText('hesap yalnızca {currency_code} kayıt alır', { currency_code: a.currency_code })
        : a.requires_partner && !partner
          ? 'hesap cari ister'
          : a.requires_cost_center && !l.costCenterId
            ? 'hesap masraf merkezi ister, belgede masraf merkezi yok'
            : undefined)
    if (issue) problems.add(sourceText('"{label}" kuralındaki {code} hesabı kullanılamıyor: {issue}', { label, code: a.code, issue }))
    accounts.push(a)
  }
  return { accounts, problems: [...problems] }
}

const PARTNER_ROLES: readonly AccountRole[] = ['customer', 'supplier']

/** Aynı hesaba aynı tarafta giden satırları birleştirir, yerel tutarları verir ve fişi dengeler. */
function buildLines(
  draft: EntryDraft,
  accounts: readonly AccountRow[],
  partnerOf: LinePartner,
  documentDate: string
): NewLine[] {
  const merged = new Map<string, { line: DraftLine; account: AccountRow }>()
  for (const [i, line] of draft.lines.entries()) {
    const account = accounts[i]!
    const { role, side, taxId, cashboxId, bankAccountId, costCenterId, partnerId, rate, note } = line
    const key = [account.id, side, role, taxId, cashboxId, bankAccountId, costCenterId, partnerId, rate, note].join('|')
    const same = merged.get(key)?.line
    const local = same?.local && line.local ? { local: same.local.add(line.local) } : {}
    merged.set(key, { account, line: same ? { ...same, amount: same.amount.add(line.amount), ...local } : line })
  }
  // Defter düzeni: önce borçlar.
  const items = [...merged.values()].sort((a, b) => Number(a.line.side === 'credit') - Number(b.line.side === 'credit'))
  const local = toLocal(
    items.map((x) => x.line),
    draft.rate
  )
  const zero = Money.zero(LOCAL_CURRENCY).toDecimalString()
  return items.flatMap(({ line, account }, i) => {
    const amount = local[i]!
    if (amount.isZero()) return []
    const partner = partnerOf(line)
    const owner = PARTNER_ROLES.includes(line.role) || account.requires_partner ? partner : undefined
    const text = amount.toDecimalString()
    return [
      {
        account_id: account.id,
        debit: line.side === 'debit' ? text : zero,
        credit: line.side === 'credit' ? text : zero,
        currency_code: draft.currencyCode,
        amount_currency: line.amount.toDecimalString(),
        rate: draft.currencyCode === LOCAL_CURRENCY ? '1' : (line.rate ?? draft.rate),
        partner_id: owner?.id ?? null,
        partner_code: owner?.code ?? '',
        partner_name: owner?.name ?? '',
        description: line.note ? `${roleInfo(line.role).label}: ${line.note}` : roleInfo(line.role).label,
        document_type: draft.documentType,
        document_no: draft.documentNo,
        document_date: documentDate,
        cashbox_id: line.cashboxId ?? null,
        bank_account_id: line.bankAccountId ?? null,
        cost_center_id: line.costCenterId ?? null,
      },
    ]
  })
}

const SAME_ACCOUNT = sourceText('evrakın hesabı değişmedi; fiş gerekmez')
/** Evrakın iki satırı da aynı hesaba düşüyorsa (tahsile verilen çek yine 101'de) o evrak fişe yazılmaz. */
function movedOnly(draft: EntryDraft, accounts: readonly AccountRow[]): [EntryDraft, AccountRow[]] {
  const inside = (n: number) => !PARTNER_ROLES.includes(draft.lines[n]!.role)
  const keep = (n: number) => {
    const pair = n ^ 1
    return !(inside(n) && inside(pair) && accounts[n]!.id === accounts[pair]!.id)
  }
  return [{ ...draft, lines: draft.lines.filter((_, n) => keep(n)) }, accounts.filter((_, n) => keep(n))]
}

/** Kuralları bu belge türlerinden önce yüklenmiş şirkette türün rolleri eksiktir. */
const PAYROLL_EVENTS = [PAYROLL_POSTED, TERMINATION_CALCULATED, SEVERANCE_PROVISION_POSTED]
const ASSET_EVENTS = [DEPRECIATION_POSTED, ASSET_DISPOSED, ASSET_REVALUED]
const LATER_ROLES: Partial<Record<PostedDocument['kind'], readonly string[]>> = {
  instrument_slip: [INSTRUMENT_SLIP_POSTED],
  payroll: PAYROLL_EVENTS,
  termination: PAYROLL_EVENTS,
  severance_provision: PAYROLL_EVENTS,
  stock: [STOCK_VALUED],
  depreciation: ASSET_EVENTS,
  disposal: ASSET_EVENTS,
  revaluation: ASSET_EVENTS,
  expense: [EXPENSE_APPROVED],
}

/** Belgedeki masraf merkezleri, kaynak modülde yazılan koduyla; tanımsız ya da pasif olanlar sorun döner. */
async function centersOf(deps: AccountingDeps, codes: readonly string[]) {
  const all = new Map((await deps.t.costCenters.find({})).map((c) => [c.code, c]))
  const centers = new Map<string, CostCenterRow>()
  const problems: string[] = []
  for (const code of new Set(codes.filter((c) => c.trim()))) {
    const center = all.get(code.trim())
    if (!center) problems.push(sourceText('"{code}" kodlu masraf merkezi muhasebede tanımlı değil', { code }))
    else if (!center.is_active) problems.push(`"${code}" kodlu masraf merkezi pasif`)
    else centers.set(code, center)
  }
  return { centers, problems }
}

const NOTHING_TO_POST: Partial<Record<PostedDocument['kind'], string>> = translated({
  instrument_slip: SAME_ACCOUNT,
  stock: 'satın alınan malın girişini ve iadesini fatura muhasebeleştirir; ayrı fiş gerekmez',
})

async function postDocument(
  deps: AccountingDeps,
  ctx: HandlerContext,
  event: SourceEvent,
  doc: PostedDocument
): Promise<Outcome> {
  const { source } = doc
  const partners = new Map<string, PartnerRef>()
  for (const id of partnersOf(doc)) {
    const found = await deps.partners.get(id)
    if (!found) return { status: 'failed', error: sourceText('belgenin carisi bulunamadı') }
    partners.set(id, found)
  }
  const partner = partners.size === 1 ? [...partners.values()][0] : undefined
  const partnerOf: LinePartner = (l) => (l.partnerId ? partners.get(l.partnerId) : partner)
  const products = new Map<string, ProductRef>()
  for (const variantId of new Set(variantsOf(doc))) {
    const product = await deps.products.find(variantId)
    if (product) products.set(variantId, product)
  }
  const { centers, problems: unknown } = await centersOf(deps, centerCodesOf(doc))
  if (unknown.length) return { status: 'failed', error: unknown.join('; ') }
  const draft = draftOf(doc, partner, products, partners, centers)
  if (!draft.lines.length)
    return {
      status: 'skipped',
      error: NOTHING_TO_POST[doc.kind] ?? sourceText('belgenin tutarı sıfır; fiş gerekmez'),
    }
  const period = await findPeriod(deps, source.date)
  const module = sourceModule(event.event_type)
  const closed = eventPeriodIssue(source.date, period, module)
  if (closed) return { status: 'failed', error: closed }
  // İlk dilimden kalan şirkette mali yıl, kurallar gelmeden açılmıştır.
  if (!(await deps.t.rules.count({}))) await loadDefaultRules(deps, ctx)
  const later = LATER_ROLES[doc.kind]
  if (later) {
    const roles = rolesOf(later)
    if (!(await deps.t.rules.select({ where: { account_role: { in: roles } }, limit: 1 })).length)
      await loadDefaultRules(deps, ctx, roles)
  }
  // Türün kuralları yüklendikten sonra eklenen rollerin varsayılanı, rolün geçtiği ilk fişte gelir (ADR-0039).
  for (const role of ADDED_ROLES)
    if (draft.lines.some((l) => l.role === role) && !(await deps.t.rules.count({ account_role: role }))) await loadDefaultRules(deps, ctx, [role])
  const { accounts, problems } = await resolveAccounts(deps, event, draft, partnerOf, products, period!)
  if (problems.length) return { status: 'failed', error: problems.join('; ') }
  const [entryDraft, used] = doc.kind === 'instrument_slip' ? movedOnly(draft, accounts) : [draft, accounts]
  const lines = buildLines(entryDraft, used, partnerOf, source.date)
  if (!lines.length) return { status: 'skipped', error: SAME_ACCOUNT }

  const now = ctx.now().toISOString()
  const entry: EntryRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(ENTRY_SEQUENCE.code, { date: source.date }),
    journal_no: null,
    date: source.date,
    period_id: period!.id,
    type: draft.type,
    description: partner ? `${draft.title} · ${partner.name}` : draft.title,
    status: 'posted',
    source_module: module,
    source_event: event.event_type,
    source_type: source.type,
    source_id: source.id,
    source_no: source.no,
    ...sums(lines),
    reversal_of_id: null,
    reversal_reason: '',
    posted_at: now,
    posted_by: event.actor_id,
    approval_request_id: null,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.entries.insert(entry)
  await writeLines(deps, ctx, { id: entry.id, period_id: period!.id, posted: true }, lines)
  publishPosted(ctx, entry)
  ctx.audit.resource(ENTRY_RESOURCE, entry.id, { number: { after: entry.number }, source: { after: source.no } })
  return { status: 'posted', entryId: entry.id }
}

/** İş kuralı 6: iptal, belgenin fişinin ters fişini üretir; asıl fiş silinmez. */
async function reverseDocument(
  deps: AccountingDeps,
  ctx: HandlerContext,
  event: SourceEvent,
  doc: Extract<SourceEventDocument, { kind: 'cancelled' }>
): Promise<Outcome> {
  const { type, id, date: given } = doc.source
  const module = sourceModule(event.event_type)
  const ref = { source_module: module, source_type: type, source_id: id }
  // Geri alınıp yeniden kesinleşen belgede (bordro) iptal, kendinden önceki son kesinleşmeye aittir.
  const [posting] = (await deps.t.postingLog.find(ref))
    .filter((r) => r.event_type !== event.event_type && r.occurred_at <= event.occurred_at)
    .sort((x, y) => (x.occurred_at < y.occurred_at ? 1 : -1))
  if (posting?.status === 'skipped')
    return { status: 'skipped', error: sourceText('asıl belge kapsam dışı; ters kayıt gerekmez') }
  const original = posting?.entry_id ? await deps.t.entries.findOne({ id: posting.entry_id }) : undefined
  if (!original)
    return { status: 'failed', error: sourceText('asıl belgenin fişi yok; önce o olayı işleyin ya da kapsam dışı bırakın') }
  if (original.status !== 'posted') return { status: 'skipped', error: sourceText('belgenin fişi zaten ters kaydedilmiş') }
  const wanted = given || localDate(new Date(event.occurred_at))
  const date = wanted > original.date ? wanted : original.date
  const period = await findPeriod(deps, date)
  const closed = eventPeriodIssue(date, period, module)
  if (closed) return { status: 'failed', error: closed }
  const reversal = await writeReversal(deps, ctx, original, {
    version: original.version,
    date,
    period: period!,
    reason: doc.reason || sourceText('Belge iptal edildi'),
    event: event.event_type,
    postedBy: event.actor_id,
  })
  return { status: 'posted', entryId: reversal.id }
}

/** İş hatası (tutarsız belge vb.) olayı `failed` yapar; beklenmeyen hata yeniden denenmek üzere yayılır. */
async function processEvent(deps: AccountingDeps, ctx: HandlerContext, event: SourceEvent): Promise<Outcome> {
  const { doc } = event
  try {
    return doc.kind === 'cancelled'
      ? await reverseDocument(deps, ctx, event, doc)
      : await postDocument(deps, ctx, event, doc)
  } catch (error) {
    if (error instanceof DomainError) return { status: 'failed', error: error.message }
    throw error
  }
}

const patchOf = (o: Outcome) => ({
  status: o.status,
  error: o.status === 'posted' ? '' : o.error,
  entry_id: o.status === 'posted' ? o.entryId : null,
})

// --- İşleyiciler --------------------------------------------------------------------------------

export function postingHandlers(deps: AccountingDeps, readEvent: ReadSourceEvent) {
  const load = async (id: string) => {
    const row = await deps.t.postingLog.lockForUpdate({ id })
    if (!row) throw new NotFoundError(sourceText('Olay kaydı bulunamadı.'))
    return row
  }

  const record: CommandHandlerRegistration<
    { eventId: string; eventType: string; occurredAt: string; actorId: string | null; payload: unknown },
    void
  > = {
    command: RecordSourceEvent,
    access: { permission: 'accounting.entry.record' },
    async handle(input, ctx) {
      if (await deps.t.postingLog.count({ event_id: input.eventId })) return
      const doc = readEvent(input.eventType, input.payload)
      const event = { event_type: input.eventType, occurred_at: input.occurredAt, actor_id: input.actorId }
      const outcome = await processEvent(deps, ctx, { ...event, doc })
      const now = ctx.now().toISOString()
      await deps.t.postingLog.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        event_id: input.eventId,
        ...event,
        source_module: sourceModule(input.eventType),
        source_type: doc.source.type,
        source_id: doc.source.id,
        source_no: doc.source.no,
        document_date: doc.source.date || localDate(new Date(input.occurredAt)),
        payload: JSON.stringify(input.payload),
        ...patchOf(outcome),
        attempts: 1,
        version: 1,
        created_at: now,
        updated_at: now,
      })
    },
  }

  type Filter = { status?: PostingStatusDto; source?: { module: string; type: string; id: string } }
  const list: QueryHandlerRegistration<Filter, PostingEventDto[]> = {
    query: ListPostingEvents,
    access: READ,
    validate: validator((r, input) => {
      const status = (r.text('status') || undefined) as PostingStatusDto | undefined
      if (status && !['posted', 'failed', 'skipped'].includes(status))
        r.issues.push({ path: 'status', message: sourceText('geçersiz') })
      const out: Filter = status ? { status } : {}
      if ((input as Filter | null)?.source) {
        const s = r.nested('source')
        out.source = {
          module: s.text('module', { required: true }) ?? '',
          type: s.text('type', { required: true }) ?? '',
          id: s.text('id', { required: true, pattern: ID }) ?? '',
        }
        r.absorb('source', s)
      }
      return out
    }),
    async handle({ status, source }) {
      const rows = await deps.t.postingLog.find(
        {
          ...(status ? { status } : {}),
          ...(source ? { source_module: source.module, source_type: source.type, source_id: source.id } : {}),
        },
        {
          orderBy: [
            ['occurred_at', 'desc'],
            ['event_id', 'desc'],
          ],
        }
      )
      return rows.map(toEvent)
    },
  }
  const page: QueryHandlerRegistration<{ status: PostingStatusDto; grid: PageRequest }, PageResult<PostingEventDto>> = {
    query: PagePostingEvents,
    access: READ,
    validate: validator((r) => {
      const status = (r.text('status', { required: true }) ?? '') as PostingStatusDto
      if (!['posted', 'failed', 'skipped'].includes(status)) r.issues.push({ path: 'status', message: sourceText('geçersiz') })
      return { status, grid: readPageRequest(r) }
    }),
    async handle({ status, grid }) {
      const found = await tablePage<PostingLogRow>(
        deps.t.postingLog,
        { where: { status }, orderBy: [['occurred_at', 'desc']] },
        grid,
        { document: 'source_no', event: 'event_type' }
      )
      return { ...found, rows: found.rows.map(toEvent) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PostingEventDto> = {
    query: GetPostingEvent,
    access: READ,
    validate: validator(readId),
    async handle({ id }) {
      const row = await deps.t.postingLog.findOne({ id })
      if (!row) throw new NotFoundError(sourceText('Olay kaydı bulunamadı.'))
      return toEvent(row)
    },
  }

  const reprocess: CommandHandlerRegistration<{ ids?: readonly string[] }, ReprocessResultDto> = {
    command: ReprocessPostingEvents,
    access: MANAGE,
    validate: validator((r, input) =>
      (input as { ids?: unknown } | null)?.ids === undefined ? {} : { ids: r.list('ids', { pattern: ID }) }
    ),
    async handle(input, ctx) {
      const rows = input.ids
        ? await Promise.all(input.ids.map(load))
        : await deps.t.postingLog.find({ status: 'failed' })
      if (rows.some((r) => r.status === 'posted')) throw new ConflictError(sourceText('Bu olayın fişi zaten oluşmuş.'))
      // Belge, iptalinden önce işlensin.
      const order = (r: PostingLogRow) => `${r.occurred_at}|${r.event_id}`
      rows.sort((a, b) => (order(a) < order(b) ? -1 : 1))
      const result = { posted: 0, failed: 0, skipped: 0 }
      for (const row of rows) {
        let outcome: Outcome
        try {
          const doc = readEvent(row.event_type, JSON.parse(row.payload))
          outcome = await processEvent(deps, ctx, { ...row, doc })
        } catch (error) {
          if (error instanceof AuthorizationError)
            throw new AuthorizationError(
              sourceText('Olayları yeniden işlemek için rolünüzde carileri ve ürünleri görüntüleme izinleri de olmalı.'),
              { cause: error }
            )
          throw error
        }
        result[outcome.status]++
        await deps.t.postingLog.updateVersioned({ id: row.id }, row.version, {
          ...patchOf(outcome),
          attempts: row.attempts + 1,
          updated_at: ctx.now().toISOString(),
        })
      }
      if (rows.length)
        ctx.audit.resource(POSTING_RESOURCE, rows.length === 1 ? rows[0]!.id : 'toplu', {
          posted: { after: result.posted },
          failed: { after: result.failed },
          skipped: { after: result.skipped },
        })
      return result
    },
  }
  const skip: CommandHandlerRegistration<Ref & { reason: string }, PostingEventDto> = {
    command: SkipPostingEvent,
    access: MANAGE,
    validate: validator((r) => ({ ...readRef(r), reason: r.text('reason', { required: true, max: 500 }) ?? '' })),
    async handle(input, ctx) {
      const row = await load(input.id)
      if (row.status !== 'failed') throw new ConflictError(sourceText('Yalnızca eşlenemeyen olay kapsam dışı bırakılabilir.'))
      const patch = { status: 'skipped' as const, error: input.reason, updated_at: ctx.now().toISOString() }
      const version = await deps.t.postingLog.updateVersioned({ id: row.id }, input.version, patch)
      ctx.audit.resource(POSTING_RESOURCE, row.id, {
        status: { before: 'failed', after: 'skipped' },
        reason: { after: input.reason },
      })
      return toEvent({ ...row, ...patch, version })
    },
  }
  return { queries: [list, page, get], commands: [record, reprocess, skip] }
}
