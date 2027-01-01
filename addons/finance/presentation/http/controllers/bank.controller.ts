/** Finans · Banka ekstreleri, satır eşleştirme ve eşleştirme kuralları. */
import { __, translated } from '@atlas/kernel'
import { decodeText, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateBankRule,
  DeleteBankRule,
  DeleteBankStatement,
  GetBankLineCandidates,
  GetBankStatement,
  GetTreasuryLookups,
  ImportBankStatement,
  ListBankRules,
  ListBankStatements,
  MatchBankLine,
  RefreshBankSuggestions,
  UnmatchBankLine,
  UpdateBankRule,
  type BankLineDto,
  type BankMatchTarget,
  type BankRuleInput,
  type CashPurpose,
} from '../../../contracts/index.ts'
import { purposeLabel, purposeOptions } from '../accounts.ts'
import { dmy, flag, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

const FORMAT = { csv: 'CSV', mt940: 'MT940', camt053: 'CAMT.053' } as const
const STATEMENT = translated({
  imported: { text: 'Yüklendi', variant: 'neutral' },
  reconciling: { text: 'Eşleştiriliyor', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
} as const)
const LINE = translated({
  unmatched: { text: 'Eşleşmedi', variant: 'neutral' },
  suggested: { text: 'Öneri var', variant: 'info' },
  matched: { text: 'Eşleşti', variant: 'success' },
  ignored: { text: 'Yok sayıldı', variant: 'neutral' },
} as const)
const BY = translated({ reference: 'referans', iban: 'karşı IBAN', rule: 'kural', amount: 'tutar ve tarih' } as const)
const VIEWS = translated({ open: 'Bekleyen', matched: 'Eşleşen', ignored: 'Yok sayılan', all: 'Tümü' } as const)
/** Bir sayfada gösterilen satır; kalanlar öndekiler sonuçlandıkça gelir */
const SHOWN = 200
const PICK = 'pick_'

type Extra = { failure?: FormFailure; saved?: string; values?: Record<string, string> }

function proposal(line: BankLineDto): string {
  const s = line.suggestion
  if (!s) return ''
  const out = line.amount.startsWith('-')
  const text = {
    move: __('Defterdeki kayıt: {label}', { label: s.label }),
    payment: __('Yeni {out}: {label}', { out: out ? __('ödeme') : __('tahsilat'), label: s.label }),
    transfer: __('Virman: {label}', { label: s.label }),
    entry: out ? __('Yeni çıkış fişi') : __('Yeni giriş fişi'),
    ignore: __('Yok say'),
  }[s.target.kind]
  return `${text} (${BY[s.by]})`
}
function documentUrl(ctx: HttpRequestContext, m: NonNullable<BankLineDto['matched']>): string {
  if (m.docType === 'entry') return ctx.url('cash-entries.show', { id: m.docId })
  if (m.docType === 'instrument') return ctx.url('instrument-slips.show', { id: m.docId })
  return ctx.url(`${m.direction === 'in' ? 'receipts' : 'payments'}.show`, { id: m.docId })
}

// --- Ekstreler ----------------------------------------------------------------------------------

async function list(ctx: HttpRequestContext, extra: Extra = {}, status?: number): Promise<HttpResponse> {
  const [rows, { accounts }] = await Promise.all([ctx.queries.ask(ListBankStatements, {}), ctx.queries.ask(GetTreasuryLookups, {})])
  return respond.view(
    'finance::bank-statements/index',
    {
      values: { bankAccountId: '' },
      accounts: accounts.filter((a) => a.kind === 'bank').map((a) => ({ value: a.id, label: `${a.name} (${a.currencyCode})`, sublabel: a.code })),
      rows: rows.map((s) => ({
        account: s.accountName,
        period: `${dmy(s.periodFrom)} – ${dmy(s.periodTo)}`,
        file: s.fileName,
        format: FORMAT[s.format],
        lines: s.lineCount,
        open: s.openCount,
        badge: STATEMENT[s.status],
        href: ctx.url('bank-statements.show', { id: s.id }),
      })),
      links: { import: ctx.url('bank-statements.import'), rules: ctx.url('bank-rules.index') },
      ...(ctx.query.deleted === '1' ? { saved: __('Ekstre silindi.') } : {}),
      ...extra,
    },
    status
  )
}
export const index = (ctx: HttpRequestContext) => list(ctx)

export async function importFile(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { bankAccountId: str(ctx.body.bankAccountId) }
  const file = ctx.files.file
  if (!file || file.size === 0) return list(ctx, { failure: { message: __('Bir ekstre dosyası seçin.'), fields: { file: 'zorunlu' } }, values }, 422)
  if (/\.(xlsx?|pdf)$/i.test(file.name))
    return list(ctx, { failure: { message: __('Excel dosyasını CSV olarak kaydedip yükleyin; PDF ekstre okunamaz.'), fields: { file: 'desteklenmeyen dosya' } }, values }, 422)
  try {
    const r = await ctx.commands.dispatch(ImportBankStatement, { ...values, fileName: file.name, content: decodeText(file.bytes) })
    return respond.redirect(`${ctx.url('bank-statements.show', { id: r.id })}?added=${r.added}&skipped=${r.skipped}`)
  } catch (error) {
    return list(ctx, { failure: formFailure(error), values }, 422)
  }
}

async function detail(ctx: HttpRequestContext, extra: Extra = {}, status?: number): Promise<HttpResponse> {
  const id = ctx.params.id!
  const s = await ctx.queries.ask(GetBankStatement, { id })
  const view = (str(ctx.query.view) in VIEWS ? str(ctx.query.view) : s.openCount ? 'open' : 'all') as keyof typeof VIEWS
  const self = ctx.url('bank-statements.show', { id })
  const lines = s.lines.filter((l) => view === 'all' || (view === 'open' ? l.status === 'unmatched' || l.status === 'suggested' : l.status === view))
  const added = Number(ctx.query.added) || 0
  const skipped = Number(ctx.query.skipped) || 0
  const matched = Number(ctx.query.matched) || 0
  const saved = added
    ? __('{added} hareket yüklendi{skipped}. Hiçbir kayıt açılmadı; önerileri onaylayın.', { added, skipped: skipped ? __(', daha önce yüklenmiş {skipped} hareket atlandı', { skipped }) : '' })
    : matched
      ? __('{matched} satır eşleşti.', { matched })
      : ''
  const differs = s.closingBalance && s.bookBalance !== null && Number(s.closingBalance) !== Number(s.bookBalance)
  const money = (v: string | null) => (v ? `${trMoney(v)} ${s.currencyCode}` : v === null ? __('Görme izniniz yok') : __('Dosyada yok'))
  return respond.view(
    'finance::bank-statements/show',
    {
      statement: { ...s, period: `${dmy(s.periodFrom)} – ${dmy(s.periodTo)}`, format: FORMAT[s.format], badge: STATEMENT[s.status] },
      figures: [
        { label: __('Bekleyen satır'), value: String(s.openCount) },
        { label: __('Ekstre kapanışı'), value: money(s.closingBalance) },
        { label: __('Defter bakiyesi'), value: money(s.bookBalance) },
      ],
      warning: differs && s.status === 'done' ? __('Bütün satırlar eşleşti ama defter bakiyesi ekstre kapanışından farklı. Ekstrede olmayan bir defter kaydı ya da eksik açılış bakiyesi olabilir.') : '',
      views: Object.entries(VIEWS).map(([value, label]) => ({ label, href: `${self}?view=${value}`, active: value === view })),
      active: VIEWS[view],
      hidden: Math.max(0, lines.length - SHOWN),
      pickable: lines.slice(0, SHOWN).some((l) => l.suggestion),
      rows: lines.slice(0, SHOWN).map((l) => ({
        id: l.id,
        version: l.version,
        date: dmy(l.date),
        amount: trMoney(l.amount),
        text: l.description,
        party: [l.counterpartyName, l.counterpartyIban].filter(Boolean).join(' · '),
        reference: l.reference,
        badge: LINE[l.status],
        proposal: proposal(l),
        document: l.matched ? { no: l.matched.docNo, href: documentUrl(ctx, l.matched) } : null,
        open: l.status === 'unmatched' || l.status === 'suggested',
        href: ctx.url('bank-lines.candidates', { id: l.id }),
        undo: ctx.url('bank-lines.undo', { id: l.id }),
      })),
      links: {
        index: ctx.url('bank-statements.index'),
        confirm: ctx.url('bank-statements.confirm', { id }),
        refresh: ctx.url('bank-statements.refresh', { id }),
        remove: ctx.url('bank-statements.delete', { id }),
      },
      saved,
      ...extra,
    },
    status
  )
}
export const show = (ctx: HttpRequestContext) => detail(ctx)

/** Seçilen önerileri tek tek onaylar; hatalı satır diğerlerini durdurmaz. */
export async function confirm(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const picks = Object.keys(ctx.body).filter((k) => k.startsWith(PICK)).map((k) => k.slice(PICK.length))
  if (!picks.length) return detail(ctx, { failure: { message: __('Listeden en az bir öneri seçin.'), fields: {} } }, 422)
  const { lines } = await ctx.queries.ask(GetBankStatement, { id })
  const problems: string[] = []
  let matched = 0
  for (const line of lines) {
    if (!picks.includes(line.id)) continue
    // Kullanıcının gördüğü öneri onaylanır: satır bu arada değiştiyse sürüm tutmaz.
    const version = Number(ctx.body[`${PICK}${line.id}`])
    if (!line.suggestion) {
      problems.push(__('{date} {amount}: öneri artık geçerli değil', { date: dmy(line.date), amount: trMoney(line.amount) }))
      continue
    }
    try {
      await ctx.commands.dispatch(MatchBankLine, { id: line.id, version, target: line.suggestion.target })
      matched++
    } catch (error) {
      const f = formFailure(error)
      problems.push(`${dmy(line.date)} ${trMoney(line.amount)}: ${Object.values(f.fields)[0] ?? f.message}`)
    }
  }
  if (!problems.length) return respond.redirect(`${ctx.url('bank-statements.show', { id })}?matched=${matched}`)
  const more = problems.length > 5 ? __(' ve {count} satır daha', { count: problems.length - 5 }) : ''
  return detail(ctx, { failure: { message: __('{matched} satır eşleşti, {count} satır eşleşmedi. {problems}{more}.', { matched, count: problems.length, problems: problems.slice(0, 5).join('; '), more }), fields: {} } }, 422)
}

export async function refresh(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(RefreshBankSuggestions, { id: ctx.params.id! })
  return respond.redirect(ctx.url('bank-statements.show', { id: ctx.params.id! }))
}
export async function remove(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteBankStatement, { id: ctx.params.id!, version: Number(ctx.body.version) })
    return respond.redirect(`${ctx.url('bank-statements.index')}?deleted=1`)
  } catch (error) {
    return detail(ctx, { failure: formFailure(error) }, 422)
  }
}

// --- Satır --------------------------------------------------------------------------------------

async function linePage(ctx: HttpRequestContext, extra: Extra = {}, status?: number): Promise<HttpResponse> {
  const c = await ctx.queries.ask(GetBankLineCandidates, { lineId: ctx.params.id! })
  const statement = ctx.url('bank-statements.show', { id: c.statementId })
  const { line } = c
  if (line.status === 'matched' || line.status === 'ignored') return respond.redirect(`${statement}?view=${line.status}`)
  const out = line.amount.startsWith('-')
  const t = line.suggestion?.target
  return respond.view(
    'finance::bank-statements/line',
    {
      line: { ...line, date: dmy(line.date), valueDate: dmy(line.valueDate), amount: trMoney(line.amount), proposal: proposal(line) },
      options: {
        kinds: [
          { value: 'move', label: __('Defterdeki kayıtla eşleştir') },
          { value: 'payment', label: out ? __('Yeni ödeme aç') : __('Yeni tahsilat aç') },
          { value: 'entry', label: out ? __('Yeni çıkış fişi aç (masraf, vergi)') : __('Yeni giriş fişi aç (faiz, iade)') },
          { value: 'transfer', label: __('Kendi hesabımıza virman') },
          { value: 'ignore', label: __('Yok say') },
        ],
        moves: c.moves.map((m) => ({ value: m.id, label: m.docNo, sublabel: `${dmy(m.date)} · ${m.description}` })),
        partners: c.partners.map((p) => ({ value: p.id, label: p.name, sublabel: p.code })),
        invoices: c.invoices.map((i) => ({ value: `${i.partnerId}:${i.id}`, label: `${i.number} · ${trMoney(i.residual)}`, sublabel: `${i.partnerName} · vade ${dmy(i.dueDate)}` })),
        accounts: c.accounts.map((a) => ({ value: a.id, label: a.name })),
        purposes: purposeOptions(out ? 'out' : 'in'),
      },
      values: {
        kind: t?.kind ?? (c.moves.length ? 'move' : 'payment'),
        moveId: t?.kind === 'move' ? t.moveId : '',
        partnerId: t?.kind === 'payment' ? t.partnerId : '',
        invoice: t?.kind === 'payment' && t.invoiceId ? `${t.partnerId}:${t.invoiceId}` : '',
        accountId: t?.kind === 'transfer' ? t.accountId : '',
        purpose: t?.kind === 'entry' ? (t.purpose ?? '') : '',
        description: line.description,
      },
      links: { statement, action: ctx.url('bank-lines.match', { id: line.id }) },
      ...extra,
    },
    status
  )
}
export const line = (ctx: HttpRequestContext) => linePage(ctx)

export async function match(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const values = Object.fromEntries(['kind', 'moveId', 'partnerId', 'invoice', 'accountId', 'purpose', 'description'].map((k) => [k, str(b[k])])) as Record<string, string>
  // Fatura seçilirse cari faturadan gelir.
  const [invoicePartner = '', invoiceId = ''] = values.invoice!.split(':')
  const target = {
    move: { kind: 'move', moveId: values.moveId! },
    payment: { kind: 'payment', partnerId: invoicePartner || values.partnerId!, ...(invoiceId ? { invoiceId } : {}) },
    transfer: { kind: 'transfer', accountId: values.accountId! },
    entry: { kind: 'entry', description: values.description!, ...(values.purpose ? { purpose: values.purpose as CashPurpose } : {}) },
  }[values.kind!] as BankMatchTarget | undefined
  try {
    const { statementId } = await ctx.queries.ask(GetBankLineCandidates, { lineId: ctx.params.id! })
    await ctx.commands.dispatch(MatchBankLine, { id: ctx.params.id!, version: Number(b.version), target: target ?? { kind: 'ignore' } })
    return respond.redirect(`${ctx.url('bank-statements.show', { id: statementId })}?matched=1`)
  } catch (error) {
    const failure = formFailure(error)
    const fields = Object.fromEntries(Object.entries(failure.fields).map(([k, m]) => [k.replace(/^target\./, '').replace(/^allocations\..*/, 'invoice'), m]))
    return linePage(ctx, { failure: { message: failure.message, fields }, values }, 422)
  }
}
export async function undo(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { statementId } = await ctx.queries.ask(GetBankLineCandidates, { lineId: ctx.params.id! })
  await ctx.commands.dispatch(UnmatchBankLine, { id: ctx.params.id!, version: Number(ctx.body.version) })
  return respond.redirect(ctx.url('bank-statements.show', { id: statementId }))
}

// --- Kurallar -----------------------------------------------------------------------------------

const FIELDS = translated({ description: 'Açıklama', name: 'Karşı taraf adı', reference: 'Referans', iban: 'Karşı IBAN' } as const)
const DIRECTIONS = translated({ any: 'Giriş ve çıkış', in: 'Yalnızca giriş', out: 'Yalnızca çıkış' } as const)
const ACTIONS = translated({ partner: 'Cariye tahsilat/ödeme', entry: 'Kasa/banka fişi', ignore: 'Yok say' } as const)
const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))

async function rulesPage(ctx: HttpRequestContext, extra: Extra = {}, status?: number): Promise<HttpResponse> {
  const { rules, partners } = await ctx.queries.ask(ListBankRules, {})
  const base = ctx.url('bank-rules.index')
  const editing = rules.find((r) => r.id === (extra.values?.id || str(ctx.query.edit)))
  return respond.view(
    'finance::bank-statements/rules',
    {
      editing: editing ? { id: editing.id, version: editing.version } : null,
      values: editing
        ? { field: editing.field, pattern: editing.pattern, direction: editing.direction, action: editing.action, partnerId: editing.partnerId, purpose: editing.purpose, priority: String(editing.priority), isActive: editing.isActive ? 'true' : '' }
        : { field: 'description', pattern: '', direction: 'any', action: 'partner', partnerId: '', purpose: '', priority: '100', isActive: 'true' },
      options: { fields: options(FIELDS), directions: options(DIRECTIONS), actions: options(ACTIONS), purposes: purposeOptions(), partners: partners.map((p) => ({ value: p.id, label: p.name, sublabel: p.code })) },
      rows: rules.map((r) => ({
        priority: r.priority,
        condition: __('{field} içinde "{pattern}"', { field: FIELDS[r.field], pattern: r.pattern }),
        direction: DIRECTIONS[r.direction],
        action: r.action === 'partner' ? `Cari: ${r.partnerName}` : [ACTIONS[r.action], purposeLabel(r.purpose)].filter(Boolean).join(' · '),
        badge: r.isActive ? { text: __('Etkin'), variant: 'success' } : { text: __('Pasif'), variant: 'neutral' },
        edit: `${base}?edit=${r.id}#rule-form`,
        remove: ctx.url('bank-rules.delete', { id: r.id }),
      })),
      links: { index: base, save: editing ? ctx.url('bank-rules.update', { id: editing.id }) : ctx.url('bank-rules.store'), statements: ctx.url('bank-statements.index') },
      ...(ctx.query.saved === '1' ? { saved: __('Kural kaydedildi. Yüklü ekstrelerde uygulamak için ekstre sayfasında önerileri yenileyin.') } : {}),
      ...extra,
    },
    status
  )
}
export const rules = (ctx: HttpRequestContext) => rulesPage(ctx)
export async function saveRule(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const values = Object.fromEntries(['field', 'pattern', 'direction', 'action', 'partnerId', 'purpose', 'priority'].map((k) => [k, str(b[k])]))
  const input = { ...values, priority: Number(values.priority) || 100, isActive: flag(b.isActive) } as unknown as BankRuleInput
  const id = ctx.params.id
  try {
    if (id) await ctx.commands.dispatch(UpdateBankRule, { ...input, id, version: Number(b.version) })
    else await ctx.commands.dispatch(CreateBankRule, input)
    return respond.redirect(`${ctx.url('bank-rules.index')}?saved=1`)
  } catch (error) {
    return rulesPage(ctx, { failure: formFailure(error), values: { ...values, isActive: flag(b.isActive) ? 'true' : '', ...(id ? { id } : {}) } }, 422)
  }
}
export async function deleteRule(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(DeleteBankRule, { id: ctx.params.id! })
  return respond.redirect(ctx.url('bank-rules.index'))
}
