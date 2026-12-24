/** Genel muhasebe · Yevmiye fişleri: liste, satır tablosuyla fiş girişi, kesinleştirme ve ters kayıt. */
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateJournalEntry,
  DeleteJournalEntry,
  GetEntryLookups,
  GetJournalEntry,
  ListFiscalYears,
  ListJournalEntries,
  PostJournalEntry,
  ReverseJournalEntry,
  UpdateJournalEntry,
  type JournalEntryDetailDto,
  type JournalEntryInput,
  type JournalLineInput,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { DOCUMENT_TYPE, ENTRY_STATUS, ENTRY_TYPE, toOptions } from '../labels.ts'

const LINE_KEYS = [
  'accountCode',
  'partnerCode',
  'description',
  'debit',
  'credit',
  'currencyCode',
  'rate',
  'documentType',
  'documentNo',
  'documentDate',
] as const
type LineValues = Record<(typeof LINE_KEYS)[number], string> & { accountName?: string; partnerName?: string }
type Values = { type: string; date: string; description: string; lines: LineValues[] }
type Extra = { failure?: FormFailure; saved?: string }

/** Yeni fişte ve her kaydetmeden sonra formun sonuna eklenen boş satır */
const BLANK_ROWS = 5
const blank = (): LineValues => Object.fromEntries(LINE_KEYS.map((k) => [k, ''])) as LineValues

// --- Liste --------------------------------------------------------------------------------------

async function listPage(ctx: HttpRequestContext, reversalsOnly: boolean): Promise<HttpResponse> {
  const status = !reversalsOnly && ENTRY_STATUS[str(ctx.query.status)] ? str(ctx.query.status) : ''
  const [entries, canCreate] = await Promise.all([
    ctx.queries.ask(ListJournalEntries, { reversalsOnly, ...(status ? { status: status as 'draft' } : {}) }),
    ctx.can('accounting.entry.create'),
  ])
  const all = ctx.url('entries.index')
  return respond.view('accounting::entries/index', {
    title: reversalsOnly ? 'Ters kayıtlar' : 'Yevmiye fişleri',
    reversalsOnly,
    canCreate: canCreate && !reversalsOnly,
    saved: ctx.query.deleted === '1' ? 'Taslak fiş silindi.' : undefined,
    active: status ? ENTRY_STATUS[status]!.text : 'Tümü',
    views: reversalsOnly
      ? []
      : [
          { label: 'Tümü', href: all, active: !status },
          ...Object.entries(ENTRY_STATUS).map(([value, b]) => ({
            label: b.text,
            href: `${all}?status=${value}`,
            active: status === value,
          })),
        ],
    rows: entries.map((e) => ({
      number: e.number || 'Taslak',
      date: dmy(e.date),
      type: ENTRY_TYPE[e.type],
      description: e.description,
      original: e.reversalOf?.number ?? '',
      source: e.source?.no ?? 'Elle',
      debit: trMoney(e.totalDebit),
      credit: trMoney(e.totalCredit),
      unbalanced: !e.isBalanced,
      badge: ENTRY_STATUS[e.status],
      href: ctx.url('entries.show', { id: e.id }),
    })),
    links: { create: ctx.url('entries.new') },
  })
}
export const index = (ctx: HttpRequestContext) => listPage(ctx, false)
export const reversals = (ctx: HttpRequestContext) => listPage(ctx, true)

// --- Kayıt --------------------------------------------------------------------------------------

const comma = (v: string) => v.replace('.', ',')
function valuesOf(e: JournalEntryDetailDto): Values {
  return {
    type: e.type,
    date: e.date,
    description: e.description,
    lines: e.lines.map((l) => {
      const local = l.currencyCode === 'TRY'
      const isDebit = Number(l.debit) > 0
      return {
        accountCode: l.accountCode,
        accountName: l.accountName,
        partnerCode: l.partnerCode,
        partnerName: l.partnerName,
        description: l.description,
        debit: isDebit ? comma(l.amountCurrency) : '',
        credit: isDebit ? '' : comma(l.amountCurrency),
        currencyCode: local ? '' : l.currencyCode,
        rate: local ? '' : comma(l.rate),
        documentType: l.documentType,
        documentNo: l.documentNo,
        documentDate: l.documentDate,
      }
    }),
  }
}

/** Boş satırlar atlanır; hata yolları (`lines.N`) kalan satırların sırasına göredir. */
function readValues(ctx: HttpRequestContext): Values {
  const raw = ctx.body.lines
  const items: unknown[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : []
  return {
    type: str(ctx.body.type),
    date: str(ctx.body.date),
    description: str(ctx.body.description),
    lines: items
      .map((item) => {
        const v = (item ?? {}) as Record<string, unknown>
        return Object.fromEntries(LINE_KEYS.map((k) => [k, str(v[k]).trim()])) as LineValues
      })
      .filter((l) => LINE_KEYS.some((k) => l[k] !== '')),
  }
}

async function toInput(ctx: HttpRequestContext, v: Values): Promise<JournalEntryInput> {
  const needsPartners = v.lines.some((l) => l.partnerCode)
  const partners = new Map(
    needsPartners ? (await ctx.queries.ask(GetEntryLookups, {})).partners.map((p) => [p.code, p.id]) : []
  )
  return {
    type: v.type as 'general',
    description: v.description,
    ...(v.date ? { date: v.date } : {}),
    lines: v.lines.map(({ partnerCode, currencyCode, ...l }): JournalLineInput => ({
      ...l,
      documentType: l.documentType as 'invoice',
      currencyCode: currencyCode.toLocaleUpperCase('en'),
      // Bilinmeyen kod kimlik biçimine uymaz ya da bulunamaz; hata satırın cari alanında görünür.
      ...(partnerCode ? { partnerId: partners.get(partnerCode) ?? '?' } : {}),
    })),
  }
}

async function form(
  ctx: HttpRequestContext,
  doc: JournalEntryDetailDto | undefined,
  values: Values,
  extra: Extra,
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canPost, canReverse, years] = await Promise.all([
    ctx.can('accounting.entry.create'),
    ctx.can('accounting.entry.post'),
    ctx.can('accounting.entry.reverse'),
    ctx.queries.ask(ListFiscalYears, {}).catch(() => []),
  ])
  const editable = canCreate && (!doc || doc.status === 'draft')
  const lookups = editable ? await ctx.queries.ask(GetEntryLookups, {}) : undefined
  const linked = (r: { id: string; number: string } | null) =>
    r ? { number: r.number, href: ctx.url('entries.show', { id: r.id }) } : null
  return respond.view(
    'accounting::entries/form',
    {
      doc: doc ?? null,
      values: { ...values, lines: editable ? [...values.lines, ...Array.from({ length: BLANK_ROWS }, blank)] : [] },
      editable,
      canPost: canPost && (doc ? doc.status === 'draft' : canCreate),
      canReverse: canReverse && doc?.status === 'posted' && !doc.reversalOf && !doc.source,
      noYear: !doc && years.length === 0,
      ...extra,
      badge: doc ? ENTRY_STATUS[doc.status] : null,
      text: doc
        ? {
            type: `${ENTRY_TYPE[doc.type]} fişi`,
            date: dmy(doc.date),
            debit: trMoney(doc.totalDebit),
            credit: trMoney(doc.totalCredit),
          }
        : null,
      lines: (doc?.lines ?? []).map((l) => ({
        account: l.accountCode,
        name: l.accountName,
        partner: l.partnerName,
        description: l.description,
        debit: Number(l.debit) ? trMoney(l.debit) : '',
        credit: Number(l.credit) ? trMoney(l.credit) : '',
        currency:
          l.currencyCode === 'TRY' ? '' : `${trMoney(l.amountCurrency)} ${l.currencyCode} × ${comma(l.rate)}`,
        document: [DOCUMENT_TYPE[l.documentType] ?? '', l.documentNo, dmy(l.documentDate)].filter(Boolean).join(' · '),
      })),
      reversedBy: linked(doc?.reversedBy ?? null),
      reversalOf: linked(doc?.reversalOf ?? null),
      options: {
        types: toOptions(ENTRY_TYPE).filter((t) => t.value !== 'closing'),
        documentTypes: toOptions(DOCUMENT_TYPE),
        accounts: lookups?.accounts ?? [],
        partners: lookups?.partners ?? [],
        currencies: lookups?.currencies ?? [],
      },
      links: {
        index: ctx.url('entries.index'),
        periods: ctx.url('periods.index'),
        action: doc ? ctx.url('entries.update', { id: doc.id }) : ctx.url('entries.store'),
        act: (action: string) => (doc ? ctx.url('entries.act', { id: doc.id, action }) : ''),
      },
    },
    status
  )
}

const SAVED: Record<string, string> = {
  saved: 'Taslak fiş kaydedildi.',
  post: 'Fiş kesinleşti.',
  reverse: 'Ters fiş oluşturuldu ve kesinleşti.',
}

export const create = (ctx: HttpRequestContext) =>
  form(ctx, undefined, { type: 'general', date: localDate(new Date()), description: '', lines: [] }, {})

const load = (ctx: HttpRequestContext, id: string) => ctx.queries.ask(GetJournalEntry, { id })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx, ctx.params.id!)
  const saved = SAVED[str(ctx.query.saved)]
  return form(ctx, doc, valuesOf(doc), saved ? { saved } : {})
}

/** Kaydeder; "Kaydet ve kesinleştir" düğmesiyle gelindiyse ardından kesinleştirir. */
async function save(ctx: HttpRequestContext, id?: string): Promise<HttpResponse> {
  const values = readValues(ctx)
  let doc: JournalEntryDetailDto
  try {
    const input = await toInput(ctx, values)
    doc = id
      ? await ctx.commands.dispatch(UpdateJournalEntry, { ...input, id, version: Number(ctx.body.version) })
      : await ctx.commands.dispatch(CreateJournalEntry, input)
  } catch (error) {
    const failure = formFailure(error)
    return form(ctx, id ? await load(ctx, id) : undefined, values, { failure }, 422)
  }
  const show = ctx.url('entries.show', { id: doc.id })
  if (str(ctx.body.intent) !== 'post') return respond.redirect(`${show}?saved=saved`)
  try {
    await ctx.commands.dispatch(PostJournalEntry, { id: doc.id, version: doc.version })
    return respond.redirect(`${show}?saved=post`)
  } catch (error) {
    // Taslak kaydedildi; yalnızca kesinleşmedi.
    const failure = formFailure(error)
    return form(ctx, doc, valuesOf(doc), { failure, saved: 'Fiş taslak olarak kaydedildi, kesinleşmedi.' }, 422)
  }
}
export const store = (ctx: HttpRequestContext) => save(ctx)
export const update = (ctx: HttpRequestContext) => save(ctx, ctx.params.id!)

export async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx, ctx.params.id!)
  const action = ctx.params.action ?? ''
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  try {
    if (action === 'delete') {
      await ctx.commands.dispatch(DeleteJournalEntry, { id: doc.id })
      return respond.redirect(`${ctx.url('entries.index')}?deleted=1`)
    }
    let target = doc.id
    if (action === 'post') await ctx.commands.dispatch(PostJournalEntry, ref)
    else if (action === 'reverse') {
      const date = str(ctx.body.date)
      const reversal = await ctx.commands.dispatch(ReverseJournalEntry, {
        ...ref,
        reason: str(ctx.body.reason),
        ...(date ? { date } : {}),
      })
      target = reversal.id
    }
    return respond.redirect(`${ctx.url('entries.show', { id: target })}?saved=${action}`)
  } catch (error) {
    return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}
