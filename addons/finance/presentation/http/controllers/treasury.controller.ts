/** Kasalar, banka hesapları, kasa ve banka fişleri, virman ve finans ayarları (Modül Kitapçığı finance). */
import { formatIban, __, translated, decimalText } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelCashEntry,
  CreateBankAccount,
  CreateCashEntry,
  CreateCashbox,
  DeleteCashEntry,
  GetBankAccount,
  GetCashEntry,
  GetCashbox,
  GetFinanceSettings,
  GetTreasuryLookups,
  ListBankAccounts,
  ListCashboxes,
  PostCashEntry,
  UpdateBankAccount,
  UpdateCashEntry,
  UpdateCashbox,
  UpdateFinanceSettings,
  PageCashEntries,
  type AccountMovementsDto,
  type BankAccountDetailDto,
  type BankAccountInput,
  type CashEntryDto,
  type CashEntryInput,
  type CashPurpose,
  type CashboxDetailDto,
  type CashboxInput,
} from '../../../contracts/index.ts'
import { ACCOUNT_TYPE, STATUS, accountInput, accountOptions, accountValue, purposeLabel, purposeOptions } from '../accounts.ts'
import { dmy, flag, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

type Values = Record<string, string>
type Extra = { failure?: FormFailure; saved?: string }
const pick = (ctx: HttpRequestContext, keys: readonly string[]): Values =>
  Object.fromEntries(keys.map((key) => [key, str(ctx.body[key])]))
const filled = (v: Values) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== ''))
const DATE = /^\d{4}-\d{2}-\d{2}$/

// --- Kasa ve banka hesapları --------------------------------------------------------------------

const ACCOUNTS = translated({
  cashbox: {
    kind: 'cashbox',
    route: 'cashboxes',
    plural: 'Kasalar',
    single: 'Kasa',
    icon: 'ti ti-wallet',
    manage: 'finance.cash.manage',
    keys: ['code', 'name', 'currencyCode', 'responsibleUserId'],
  },
  bank: {
    kind: 'bank',
    route: 'bank-accounts',
    plural: 'Banka hesapları',
    single: 'Banka hesabı',
    icon: 'ti ti-building-bank',
    manage: 'finance.bank.manage',
    keys: ['code', 'name', 'currencyCode', 'bankId', 'branch', 'iban', 'accountNo', 'type'],
  },
} as const)

export function accountController(kind: 'cashbox' | 'bank') {
  const k = ACCOUNTS[kind]
  const url = (ctx: HttpRequestContext, name: string, params?: Record<string, string>) =>
    ctx.url(`${k.route}.${name}`, params)

  async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
    const [canManage, users] = await Promise.all([
      ctx.can(k.manage),
      ctx.queries.ask(GetTreasuryLookups, {}).then((l) => new Map(l.users.map((u) => [u.id, u.name]))),
    ])
    const rows =
      kind === 'cashbox'
        ? (await ctx.queries.ask(ListCashboxes, { includeInactive: true })).map((c) => ({
            ...c,
            type: 'cash',
            info: c.responsibleUserId ? (users.get(c.responsibleUserId) ?? '') : '',
          }))
        : (await ctx.queries.ask(ListBankAccounts, { includeInactive: true })).map((b) => ({
            ...b,
            info: b.iban ? formatIban(b.iban) : b.accountNo,
          }))
    return respond.view('finance::accounts/index', {
      k,
      canManage,
      rows: rows.map((r) => ({
        code: r.code,
        name: r.name,
        type: ACCOUNT_TYPE[r.type] ?? r.type,
        info: r.info || '–',
        balance: r.balance === null ? '–' : `${trMoney(r.balance)} ${r.currencyCode}`,
        isActive: r.isActive,
        href: url(ctx, 'show', { id: r.id }),
      })),
      links: { create: url(ctx, 'new') },
    })
  }

  type Detail = CashboxDetailDto | BankAccountDetailDto
  const load = (ctx: HttpRequestContext): Promise<Detail> => {
    const range: Record<string, string> = {}
    for (const key of ['from', 'to']) if (DATE.test(str(ctx.query[key]))) range[key] = str(ctx.query[key])
    const input = { id: ctx.params.id!, ...range }
    return kind === 'cashbox' ? ctx.queries.ask(GetCashbox, input) : ctx.queries.ask(GetBankAccount, input)
  }
  const valuesOf = (d: Detail): Values => {
    const source = d as unknown as Record<string, unknown>
    return {
      ...Object.fromEntries(k.keys.map((key) => [key, str(source[key])])),
      isActive: d.isActive ? 'true' : '',
    }
  }
  const movementView = (m: AccountMovementsDto) => ({
    opening: trMoney(m.opening),
    closing: trMoney(m.closing),
    totalIn: trMoney(m.totalIn),
    totalOut: trMoney(m.totalOut),
    rows: m.moves.map((r) => ({
      date: dmy(r.date),
      no: r.docNo,
      description: r.description,
      in: Number(r.amountIn) ? trMoney(r.amountIn) : '',
      out: Number(r.amountOut) ? trMoney(r.amountOut) : '',
      balance: trMoney(r.balance),
    })),
  })

  async function form(ctx: HttpRequestContext, doc: Detail | undefined, values: Values, extra: Extra, status?: number) {
    const [lookups, canManage] = await Promise.all([ctx.queries.ask(GetTreasuryLookups, {}), ctx.can(k.manage)])
    return respond.view(
      'finance::accounts/form',
      {
        k,
        doc: doc ?? null,
        values,
        locked: !canManage,
        ...extra,
        from: str(ctx.query.from),
        to: str(ctx.query.to),
        balance: doc && doc.balance !== null ? `${trMoney(doc.balance)} ${doc.currencyCode}` : '',
        movements: doc?.movements ? movementView(doc.movements) : null,
        options: {
          currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
          banks: lookups.banks.map((b) => ({ value: b.id, label: b.name })),
          users: lookups.users.map((u) => ({ value: u.id, label: u.name })),
          types: ['current', 'pos', 'credit_card', 'loan'].map((t) => ({ value: t, label: ACCOUNT_TYPE[t] })),
        },
        links: {
          index: url(ctx, 'index'),
          action: doc ? url(ctx, 'update', { id: doc.id }) : url(ctx, 'store'),
          self: doc ? url(ctx, 'show', { id: doc.id }) : '',
          entry: doc ? `${ctx.url('cash-entries.new')}?account=${kind}:${doc.id}` : '',
        },
      },
      status
    )
  }

  const create = (ctx: HttpRequestContext) =>
    form(ctx, undefined, { currencyCode: 'TRY', type: 'current', isActive: 'true' }, {})
  const show = async (ctx: HttpRequestContext) => {
    const doc = await load(ctx)
    return form(ctx, doc, valuesOf(doc), ctx.query.saved === '1' ? { saved: __('{single} kaydedildi.', { single: k.single }) } : {})
  }
  async function save(ctx: HttpRequestContext, id?: string): Promise<HttpResponse> {
    const v: Values = { ...pick(ctx, k.keys), isActive: flag(ctx.body.isActive) ? 'true' : '' }
    const input = { ...filled(pick(ctx, k.keys)), isActive: v.isActive === 'true' }
    try {
      const ref = { id: id ?? '', version: Number(ctx.body.version) }
      // Alanlar komutun validate işlevinde denetlenir.
      let saved: { id: string }
      if (kind === 'cashbox')
        saved = id
          ? await ctx.commands.dispatch(UpdateCashbox, { ...(input as unknown as CashboxInput), ...ref })
          : await ctx.commands.dispatch(CreateCashbox, input as unknown as CashboxInput)
      else
        saved = id
          ? await ctx.commands.dispatch(UpdateBankAccount, { ...(input as unknown as BankAccountInput), ...ref })
          : await ctx.commands.dispatch(CreateBankAccount, input as unknown as BankAccountInput)
      return respond.redirect(`${url(ctx, 'show', { id: saved.id })}?saved=1`)
    } catch (error) {
      return form(ctx, id ? await load(ctx) : undefined, v, { failure: formFailure(error) }, 422)
    }
  }
  return {
    index,
    create,
    show,
    store: (ctx: HttpRequestContext) => save(ctx),
    update: (ctx: HttpRequestContext) => save(ctx, ctx.params.id!),
  }
}

// --- Kasa ve banka fişleri, virman --------------------------------------------------------------

const TYPE: Record<string, string> = translated({ in: 'Giriş', out: 'Çıkış', transfer: 'Virman' })
const ENTRY_KEYS = ['type', 'date', 'account', 'target', 'amount', 'purposeIn', 'purposeOut', 'description']
const entryUrl = (ctx: HttpRequestContext, name: string, params?: Record<string, string>) =>
  ctx.url(`cash-entries.${name}`, params)
const canManageEntries = async (ctx: HttpRequestContext) =>
  (await ctx.can('finance.cash.manage')) || (await ctx.can('finance.bank.manage'))

/** Hızlı süzgecin alanları */
const ENTRY_FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'account', label: 'Hesap' },
  { value: 'description', label: 'Açıklama' },
])

export async function entries(ctx: HttpRequestContext): Promise<HttpResponse> {
  const type = TYPE[str(ctx.query.type)] ? str(ctx.query.type) : ''
  const grid = pageRequest(ctx.query, ENTRY_FIELDS)
  const [page, canManage] = await Promise.all([
    ctx.queries.ask(PageCashEntries, { ...(type ? { type: type as 'in' } : {}), grid }),
    canManageEntries(ctx),
  ])
  const all = entryUrl(ctx, 'index')
  return respond.view('finance::cash-entries/index', {
    canManage,
    title: type === 'transfer' ? __('Virmanlar') : __('Kasa ve banka fişleri'),
    views: [
      { label: __('Tümü'), href: all, active: !type },
      ...Object.entries(TYPE).map(([value, label]) => ({
        label,
        href: `${all}?type=${value}`,
        active: type === value,
      })),
    ],
    active: type ? TYPE[type] : __('Tümü'),
    ...pageGrid(grid, page, ENTRY_FIELDS, (e) => ({
      number: e.number || __('Taslak'),
      date: dmy(e.date),
      type: TYPE[e.type],
      account: e.targetName ? `${e.accountName} → ${e.targetName}` : e.accountName,
      description: [purposeLabel(e.purpose), e.description].filter(Boolean).join(' · '),
      amount: `${trMoney(e.amount)} ${e.currencyCode}`,
      badge: STATUS[e.status],
      href: entryUrl(ctx, 'show', { id: e.id }),
    })),
    links: { create: `${entryUrl(ctx, 'new')}${type ? `?type=${type}` : ''}` },
  })
}

async function entryForm(
  ctx: HttpRequestContext,
  doc: CashEntryDto | undefined,
  values: Values,
  extra: Extra,
  status?: number
): Promise<HttpResponse> {
  const [lookups, canManage] = await Promise.all([ctx.queries.ask(GetTreasuryLookups, {}), canManageEntries(ctx)])
  return respond.view(
    'finance::cash-entries/form',
    {
      doc: doc ?? null,
      values,
      editable: canManage && (!doc || doc.status === 'draft'),
      canCancel: canManage && doc?.status === 'posted',
      ...extra,
      badge: doc ? STATUS[doc.status] : null,
      text: doc
        ? { type: TYPE[doc.type], date: dmy(doc.date), amount: `${trMoney(doc.amount)} ${doc.currencyCode}` }
        : null,
      options: {
        accounts: accountOptions(lookups.accounts),
        types: Object.entries(TYPE).map(([value, label]) => ({ value, label })),
        purposesIn: purposeOptions('in'),
        purposesOut: purposeOptions('out'),
      },
      links: {
        index: entryUrl(ctx, 'index'),
        action: doc ? entryUrl(ctx, 'update', { id: doc.id }) : entryUrl(ctx, 'store'),
        act: (action: string) => (doc ? entryUrl(ctx, 'act', { id: doc.id, action }) : ''),
      },
    },
    status
  )
}

const entryValues = (e: CashEntryDto): Values => ({
  type: e.type,
  date: e.date,
  account: accountValue(e),
  target: accountValue({ cashboxId: e.targetCashboxId, bankAccountId: e.targetBankAccountId }),
  amount: decimalText(e.amount),
  purposeIn: e.type === 'in' ? e.purpose : '',
  purposeOut: e.type === 'out' ? e.purpose : '',
  description: e.description,
})
function entryInput(v: Values): CashEntryInput {
  const target = accountInput(v.target ?? '')
  const purpose = v.type === 'in' ? v.purposeIn : v.type === 'out' ? v.purposeOut : ''
  return {
    type: v.type as 'in',
    amount: v.amount ?? '',
    description: v.description ?? '',
    ...(purpose ? { purpose: purpose as CashPurpose } : {}),
    ...(v.date ? { date: v.date } : {}),
    ...accountInput(v.account ?? ''),
    ...(target.cashboxId ? { targetCashboxId: target.cashboxId } : {}),
    ...(target.bankAccountId ? { targetBankAccountId: target.bankAccountId } : {}),
  }
}

export const entryNew = (ctx: HttpRequestContext) =>
  entryForm(
    ctx,
    undefined,
    { type: TYPE[str(ctx.query.type)] ? str(ctx.query.type) : 'in', account: str(ctx.query.account), purposeOut: str(ctx.query.purpose) },
    {}
  )

const ENTRY_SAVED: Record<string, string> = translated({
  created: 'Taslak fiş açıldı. Kontrol edip kesinleştirin.',
  header: 'Fiş güncellendi.',
  post: 'Fiş kesinleşti; hesap bakiyesine yansıdı.',
  cancel: 'Fiş iptal edildi; ters kayıt yazıldı.',
})

export async function entryShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetCashEntry, { id: ctx.params.id! })
  const saved = ENTRY_SAVED[str(ctx.query.saved)]
  return entryForm(ctx, doc, entryValues(doc), saved ? { saved } : {})
}

export async function entryStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = pick(ctx, ENTRY_KEYS)
  try {
    const doc = await ctx.commands.dispatch(CreateCashEntry, entryInput(v))
    return respond.redirect(`${entryUrl(ctx, 'show', { id: doc.id })}?saved=created`)
  } catch (error) {
    return entryForm(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function entryUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = pick(ctx, ENTRY_KEYS)
  const id = ctx.params.id!
  try {
    await ctx.commands.dispatch(UpdateCashEntry, { ...entryInput(v), id, version: Number(ctx.body.version) })
    return respond.redirect(`${entryUrl(ctx, 'show', { id })}?saved=header`)
  } catch (error) {
    return entryForm(ctx, await ctx.queries.ask(GetCashEntry, { id }), v, { failure: formFailure(error) }, 422)
  }
}

export async function entryAct(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetCashEntry, { id: ctx.params.id! })
  const action = ctx.params.action ?? ''
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  try {
    if (action === 'post') await ctx.commands.dispatch(PostCashEntry, ref)
    else if (action === 'cancel') await ctx.commands.dispatch(CancelCashEntry, { ...ref, reason: str(ctx.body.reason) })
    else if (action === 'delete') {
      await ctx.commands.dispatch(DeleteCashEntry, { id: doc.id })
      return respond.redirect(entryUrl(ctx, 'index'))
    }
    return respond.redirect(`${entryUrl(ctx, 'show', { id: doc.id })}?saved=${action}`)
  } catch (error) {
    return entryForm(ctx, doc, entryValues(doc), { failure: formFailure(error) }, 422)
  }
}

// --- Ayarlar ------------------------------------------------------------------------------------

async function settingsPage(ctx: HttpRequestContext, extra: Extra, status?: number): Promise<HttpResponse> {
  const [settings, { users }] = await Promise.all([
    ctx.queries.ask(GetFinanceSettings, {}),
    ctx.queries.ask(GetTreasuryLookups, {}),
  ])
  return respond.view(
    'finance::settings',
    {
      settings,
      users: users.map((u) => ({ value: u.id, label: u.name })),
      ...extra,
      links: { action: ctx.url('settings.update') },
    },
    status
  )
}
export const settingsShow = (ctx: HttpRequestContext) =>
  settingsPage(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})
export async function settingsUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(UpdateFinanceSettings, {
      autoReconcile: flag(ctx.body.autoReconcile),
      allowNegativeCash: flag(ctx.body.allowNegativeCash),
      ...(str(ctx.body.invoiceDueDays) ? { invoiceDueDays: Number(ctx.body.invoiceDueDays) } : {}),
      instrumentsInRisk: flag(ctx.body.instrumentsInRisk),
      blockOnBounce: flag(ctx.body.blockOnBounce),
      ...(str(ctx.body.instrumentNoticeDays) ? { instrumentNoticeDays: Number(ctx.body.instrumentNoticeDays) } : {}),
      instrumentOwnerUserId: str(ctx.body.instrumentOwnerUserId),
      ...(str(ctx.body.bankMatchDays) ? { bankMatchDays: Number(ctx.body.bankMatchDays) } : {}),
      ...(str(ctx.body.bankMatchTolerance) ? { bankMatchTolerance: str(ctx.body.bankMatchTolerance) } : {}),
      ...(str(ctx.body.collectionFollowDays) ? { collectionFollowDays: Number(ctx.body.collectionFollowDays) } : {}),
      ...(str(ctx.body.plannedNoticeDays) ? { plannedNoticeDays: Number(ctx.body.plannedNoticeDays) } : {}),
      collectionOwnerUserId: str(ctx.body.collectionOwnerUserId),
      version: Number(ctx.body.version) || 0,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return settingsPage(ctx, { failure: formFailure(error) }, 422)
  }
}
