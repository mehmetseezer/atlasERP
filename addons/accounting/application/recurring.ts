/**
 * Dağıtım şablonları (Modül Kitapçığı accounting, "Kapsam"). Taksitin yazılıp yazılmadığı fişinden anlaşılır:
 * fişi silinen ya da ters kaydedilen taksit yeniden oluşturulabilir, ayrı bir sayaç tutulmaz.
 */
import { ConflictError, Money, NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type InputIssue, type InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreateRecurringEntry,
  DeleteRecurringEntry,
  GetRecurringEntry,
  ListRecurringEntries,
  RunRecurringEntries,
  SetRecurringEntryStopped,
  type RecurringEntryDetailDto,
  type RecurringEntryDto,
  type RecurringEntryInput,
  type RecurringRunDto,
} from '../contracts/index.ts'
import { LOCAL_CURRENCY } from '../domain/entry.ts'
import { ZERO, local } from '../domain/ledger.ts'
import { storedPeriodName } from '../domain/periods.ts'
import { RECURRING_KINDS, installments, type Installment, type RecurringKind } from '../domain/recurring.ts'
import { accountIssue } from './accounts.ts'
import { RECURRING_RESOURCE, failOn, readId, readRef, validator, type AccountingDeps, type Ref } from './deps.ts'
import { writeSystemEntry, type NewLine } from './entries.ts'
import { checkPeriod, findPeriod } from './periods.ts'
import type { AccountRow, EntryRow, RecurringEntryRow } from './rows.ts'
import { loadSettings } from './settings.ts'

const READ = { permission: 'accounting.entry.read' } as const
const CREATE = { permission: 'accounting.entry.create' } as const
export const RECURRING_SOURCE = { source_module: 'accounting', source_type: 'recurring' } as const
const MONTH = /^20\d{2}-(?:0[1-9]|1[0-2])$/

const slotNo = (r: RecurringEntryRow, i: Installment) => sourceText('Dağıtım {no}/{months}', { no: i.no, months: r.months })
/** Geçerli fişler, taksit numarasıyla; ters kaydedilen ve ters kayıt fişi sayılmaz. */
async function entriesOf(deps: AccountingDeps, id: string): Promise<Map<string, EntryRow>> {
  const rows = await deps.t.entries.find({ ...RECURRING_SOURCE, source_id: id })
  return new Map(rows.filter((e) => e.status !== 'reversed' && !e.reversal_of_id).map((e) => [e.source_no, e]))
}
const planOf = (r: RecurringEntryRow) => installments(r.total, r.start_month, r.months)

/** `until` ayına kadar (dahil) fişi yazılmamış taksitler */
export async function waitingInstallments(deps: AccountingDeps, until: string): Promise<Array<{ name: string; date: string; amount: string }>> {
  const out: Array<{ name: string; date: string; amount: string }> = []
  for (const r of await deps.t.recurring.find({ is_stopped: 0 })) {
    const entries = await entriesOf(deps, r.id)
    for (const i of planOf(r)) if (i.date.slice(0, 7) <= until && !entries.has(slotNo(r, i))) out.push({ name: r.name, date: i.date, amount: i.amount })
  }
  return out
}

interface Names {
  readonly accounts: ReadonlyMap<string, AccountRow>
  readonly centers: ReadonlyMap<string, string>
}
const namesOf = async (deps: AccountingDeps): Promise<Names> => ({
  accounts: new Map((await deps.t.accounts.find({})).map((a) => [a.id, a])),
  centers: new Map((await deps.t.costCenters.find({})).map((c) => [c.id, c.code])),
})

function toDto(r: RecurringEntryRow, entries: ReadonlyMap<string, EntryRow>, names: Names): RecurringEntryDto {
  const posted = [...entries.values()].filter((e) => e.status === 'posted')
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    accountFrom: names.accounts.get(r.account_from_id)!.code,
    accountTo: names.accounts.get(r.account_to_id)!.code,
    costCenterId: r.cost_center_id,
    costCenterCode: names.centers.get(r.cost_center_id ?? '') ?? '',
    total: r.total,
    startMonth: r.start_month,
    months: r.months,
    postedCount: posted.length,
    postedTotal: posted.reduce((s, e) => s.add(local(e.total_debit)), ZERO).toDecimalString(),
    status: posted.length >= r.months ? 'done' : r.is_stopped ? 'stopped' : 'active',
    version: r.version,
  }
}

async function detail(deps: AccountingDeps, r: RecurringEntryRow): Promise<RecurringEntryDetailDto> {
  const [entries, names] = [await entriesOf(deps, r.id), await namesOf(deps)]
  return {
    ...toDto(r, entries, names),
    accountFromName: names.accounts.get(r.account_from_id)!.name,
    accountToName: names.accounts.get(r.account_to_id)!.name,
    installments: planOf(r).map((i) => {
      const e = entries.get(slotNo(r, i))
      return { ...i, entry: e ? { id: e.id, number: e.number ?? '', status: e.status === 'draft' ? 'draft' : 'posted' } : null }
    }),
  }
}

/** Dağıtım hesabı carisiz, TL ve kayıt alan bir hesap olmalıdır; masraf merkezi yalnızca karşı hesapta yazılır. */
function plainAccountIssue(a: AccountRow | undefined): string | undefined {
  // Seçenek (7/A, 7/B) mali yıla bağlıdır; fiş yazılırken denetlenir.
  if (!a) return __('hesap bulunamadı')
  if (!a.is_active) return __('pasif hesaba kayıt yapılamaz')
  if (!a.is_postable) return __('bu hesaba kayıt yapılamaz; alt hesabı seçin')
  if (a.requires_partner) return __('cari isteyen hesap dağıtılamaz')
  if (a.currency_code && a.currency_code !== LOCAL_CURRENCY) return __('dövizli hesap kullanılamaz')
  return undefined
}

export function recurringHandlers(deps: AccountingDeps) {
  const load = async (id: string, lock = false) => {
    const row = lock ? await deps.t.recurring.lockForUpdate({ id }) : await deps.t.recurring.findOne({ id })
    if (!row) throw new NotFoundError(__('Dağıtım şablonu bulunamadı.'))
    return row
  }

  const list: QueryHandlerRegistration<Record<string, never>, RecurringEntryDto[]> = {
    query: ListRecurringEntries,
    access: READ,
    async handle() {
      const names = await namesOf(deps)
      const rows = await deps.t.recurring.find({}, { orderBy: [['created_at', 'desc']] })
      return Promise.all(rows.map(async (r) => toDto(r, await entriesOf(deps, r.id), names)))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, RecurringEntryDetailDto> = {
    query: GetRecurringEntry,
    access: READ,
    validate: validator(readId),
    handle: async ({ id }) => detail(deps, await load(id)),
  }

  const readInput = (r: InputReader): RecurringEntryInput => {
    const kind = r.text('kind', { required: true }) as RecurringKind
    if (kind && !RECURRING_KINDS.includes(kind)) r.issues.push({ path: 'kind', message: __('geçersiz tür') })
    const total = (r.text('total', { required: true, pattern: /^\d{1,12}(?:[.,]\d{1,2})?$/, patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar') }) ?? '').replace(',', '.')
    const costCenterId = r.text('costCenterId', { pattern: ID, patternMessage: __('masraf merkezi bulunamadı') })
    return {
      name: r.text('name', { required: true, max: 150 }) ?? '',
      kind,
      accountFrom: r.text('accountFrom', { required: true, max: 40 }) ?? '',
      accountTo: r.text('accountTo', { required: true, max: 40 }) ?? '',
      ...(costCenterId ? { costCenterId } : {}),
      total,
      startMonth: r.text('startMonth', { required: true, pattern: MONTH, patternMessage: __('YYYY-AA') }) ?? '',
      months: r.int('months', { required: true, min: 1, max: 120 }) ?? 0,
    }
  }
  const create: CommandHandlerRegistration<RecurringEntryInput, RecurringEntryDetailDto> = {
    command: CreateRecurringEntry,
    access: CREATE,
    validate: validator(readInput),
    async handle(input, ctx) {
      const issues: InputIssue[] = []
      const from = await deps.t.accounts.findOne({ code: input.accountFrom })
      const to = await deps.t.accounts.findOne({ code: input.accountTo })
      for (const [path, account] of [['accountFrom', from], ['accountTo', to]] as const) {
        const message = plainAccountIssue(account)
        if (message) issues.push({ path, message })
      }
      if (from && !/^[1-5]/.test(from.code)) issues.push({ path: 'accountFrom', message: __('bilanço hesabı seçin (180, 280, 380, 480)') })
      if (to && !/^[67]/.test(to.code)) issues.push({ path: 'accountTo', message: __('gelir ya da gider hesabı seçin') })
      if (from?.requires_cost_center) issues.push({ path: 'accountFrom', message: __('masraf merkezi isteyen hesap dağıtılamaz') })
      const center = input.costCenterId ? await deps.t.costCenters.findOne({ id: input.costCenterId }) : undefined
      if (input.costCenterId && !center?.is_active) issues.push({ path: 'costCenterId', message: __('etkin bir masraf merkezi seçin') })
      if (!input.costCenterId && to?.requires_cost_center) issues.push({ path: 'costCenterId', message: __('{code} hesabı masraf merkezi ister', { code: to.code }) })
      const total = Money.parse(input.total, LOCAL_CURRENCY)
      if (total.compare(Money.of(input.months, LOCAL_CURRENCY)) < 0) issues.push({ path: 'total', message: __('her aya en az 1 kuruş düşmeli') })
      failOn(issues)
      const now = ctx.now().toISOString()
      const row: RecurringEntryRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        name: input.name,
        kind: input.kind,
        account_from_id: from!.id,
        account_to_id: to!.id,
        cost_center_id: center?.id ?? null,
        total: total.toDecimalString(),
        start_month: input.startMonth,
        months: input.months,
        is_stopped: 0,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.recurring.insert(row)
      ctx.audit.resource(RECURRING_RESOURCE, row.id)
      return detail(deps, row)
    },
  }
  const stop: CommandHandlerRegistration<Ref & { stopped: boolean }, RecurringEntryDetailDto> = {
    command: SetRecurringEntryStopped,
    access: CREATE,
    validate: validator((r) => ({ ...readRef(r), stopped: r.bool('stopped') ?? true })),
    async handle(input, ctx) {
      const row = await load(input.id, true)
      const patch = { is_stopped: input.stopped ? 1 : 0, updated_at: ctx.now().toISOString() }
      await deps.t.recurring.updateVersioned({ id: row.id }, input.version, patch)
      ctx.audit.resource(RECURRING_RESOURCE, row.id, { stopped: { before: row.is_stopped === 1, after: input.stopped } })
      return detail(deps, await load(row.id))
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteRecurringEntry,
    access: CREATE,
    validate: validator(readId),
    async handle({ id }, ctx) {
      await load(id, true)
      if (await deps.t.entries.count({ ...RECURRING_SOURCE, source_id: id }))
        throw new ConflictError(__('Fişi oluşmuş şablon silinemez; kalan ayları durdurun.'))
      await deps.t.recurring.delete({ id })
      ctx.audit.resource(RECURRING_RESOURCE, id, { status: { after: 'deleted' } })
    },
  }

  const run: CommandHandlerRegistration<{ until: string }, RecurringRunDto> = {
    command: RunRecurringEntries,
    access: { permission: 'accounting.entry.post' },
    validate: validator((r) => ({ until: r.text('until', { required: true, pattern: MONTH, patternMessage: __('YYYY-AA') }) ?? '' })),
    async handle({ until }, ctx) {
      const { approvalThreshold: threshold } = await loadSettings(deps)
      let [posted, drafts] = [0, 0]
      const skipped: Array<{ name: string; date: string; reason: string }> = []
      for (const { id } of await deps.t.recurring.find({ is_stopped: 0 }, { orderBy: [['created_at', 'asc']] })) {
        const r = await load(id, true)
        if (r.is_stopped) continue
        const entries = await entriesOf(deps, r.id)
        const from = await deps.t.accounts.findOne({ id: r.account_from_id })
        const to = await deps.t.accounts.findOne({ id: r.account_to_id })
        for (const i of planOf(r)) {
          if (i.date.slice(0, 7) > until || entries.has(slotNo(r, i))) continue
          const period = await findPeriod(deps, i.date)
          const check = await checkPeriod(ctx, i.date, period)
          const costSet = period && (await deps.t.years.findOne({ id: period.fiscal_year_id }))!.cost_set
          const center = r.cost_center_id ? await deps.t.costCenters.findOne({ id: r.cost_center_id }) : undefined
          const reason =
            (check.open ? undefined : check.reason) ??
            plainAccountIssue(from) ?? plainAccountIssue(to) ??
            accountIssue(from, costSet!) ?? accountIssue(to, costSet!) ??
            (center && !center.is_active ? `${center.code} masraf merkezi pasif` : undefined) ??
            (to!.requires_cost_center && !center ? __('{code} hesabı masraf merkezi ister', { code: to!.code }) : undefined)
          if (reason) {
            skipped.push({ name: r.name, date: i.date, reason })
            continue
          }
          const title = `${r.name} · ${storedPeriodName(i.date)} (${i.no}/${r.months})`
          const line = (accountId: string, side: 'debit' | 'credit', costCenterId: string | null): NewLine => ({
            account_id: accountId,
            debit: side === 'debit' ? i.amount : ZERO.toDecimalString(),
            credit: side === 'credit' ? i.amount : ZERO.toDecimalString(),
            currency_code: LOCAL_CURRENCY,
            amount_currency: i.amount,
            rate: '1',
            partner_id: null,
            partner_code: '',
            partner_name: '',
            description: title,
            document_type: '',
            document_no: '',
            document_date: '',
            cashbox_id: null,
            bank_account_id: null,
            cost_center_id: costCenterId,
          })
          const target = (side: 'debit' | 'credit') => line(r.account_to_id, side, r.cost_center_id)
          const lines =
            r.kind === 'expense'
              ? [target('debit'), line(r.account_from_id, 'credit', null)]
              : [line(r.account_from_id, 'debit', null), target('credit')]
          // Onay eşiği elle girilen fişteki gibi işler: eşikteki fiş taslak kalır, kesinleştirirken onaya gider.
          const draft = !!threshold && local(i.amount).compare(local(threshold)) >= 0
          await writeSystemEntry(
            deps,
            ctx,
            { date: i.date, type: 'general', description: title, source_type: RECURRING_SOURCE.source_type, source_id: r.id, source_no: slotNo(r, i) },
            period!,
            lines,
            draft ? 'draft' : 'posted'
          )
          if (draft) drafts++
          else posted++
        }
      }
      return { posted, drafts, skipped }
    },
  }
  return { queries: [list, get], commands: [create, stop, remove, run] }
}
