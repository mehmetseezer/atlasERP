/** Hesap belirleme kuralları (Modül Kitapçığı accounting, iş kuralları 4 ve 5). */
import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreateMappingRule,
  DeleteMappingRule,
  GetMappingLookups,
  ListMappingRules,
  LoadDefaultMappingRules,
  UpdateMappingRule,
  type MappingLookupsDto,
  type MappingRuleDto,
  type MappingRuleInput,
} from '../contracts/index.ts'
import { ROLES, costSetOf, defaultRules, isRole, roleInfo, sameRule, type AccountRole, type Rule } from '../domain/mapping.ts'
import { RULE_RESOURCE, failOn, readId, readRef, validator, type AccountingDeps, type Ctx, type Ref } from './deps.ts'
import { accountIssue } from './accounts.ts'
import type { AccountRow, MappingRuleRow } from './rows.ts'

const MANAGE = { permission: 'accounting.mapping.manage' } as const
const ROLE_ORDER = Object.keys(ROLES)
const unconditional = (r: MappingRuleRow) =>
  !r.event_type && !r.partner_group_id && !r.product_category_id && !r.tax_id && !r.currency_code && !r.cost_center_id

export const toRule = (r: MappingRuleRow, accountCode: string): Rule => ({
  id: r.id,
  eventType: r.event_type,
  role: r.account_role,
  partnerGroupId: r.partner_group_id,
  categoryId: r.product_category_id,
  taxId: r.tax_id,
  currencyCode: r.currency_code,
  costCenterId: r.cost_center_id,
  priority: r.priority,
  accountCode,
})

/** Kural hesabının yıldan bağımsız sorunu (maliyet seçeneği işlenirken yıla göre denetlenir). */
const accountProblem = (a: AccountRow | undefined) => accountIssue(a, costSetOf(a?.code ?? '') || '7A')

function toDto(r: MappingRuleRow, a: AccountRow): MappingRuleDto {
  return {
    id: r.id,
    accountRole: r.account_role,
    roleLabel: isRole(r.account_role) ? roleInfo(r.account_role).label : r.account_role,
    eventType: r.event_type,
    accountId: a.id,
    accountCode: a.code,
    accountName: a.name,
    partnerGroupId: r.partner_group_id,
    productCategoryId: r.product_category_id,
    taxId: r.tax_id,
    currencyCode: r.currency_code,
    costCenterId: r.cost_center_id,
    priority: r.priority,
    isActive: r.is_active === 1,
    costSet: costSetOf(a.code),
    accountProblem: accountProblem(a) ?? '',
    version: r.version,
  }
}

/** Koşulsuz kuralı olmayan rollere (`only` verilirse yalnızca onlara) varsayılan kuralı ekler (iş kuralı 5). */
export async function loadDefaultRules(
  deps: AccountingDeps,
  ctx: Ctx,
  only?: readonly AccountRole[]
): Promise<number> {
  const accounts = new Map((await deps.t.accounts.find({})).map((a) => [a.code, a]))
  const covered = new Set((await deps.t.rules.find({})).filter(unconditional).map((r) => r.account_role))
  const now = ctx.now().toISOString()
  let added = 0
  for (const d of defaultRules()) {
    const account = accounts.get(d.accountCode)
    if (!account || covered.has(d.role) || (only && !only.includes(d.role))) continue
    await deps.t.rules.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      event_type: '',
      account_role: d.role,
      partner_group_id: null,
      product_category_id: null,
      tax_id: null,
      currency_code: null,
      cost_center_id: null,
      account_id: account.id,
      priority: 0,
      is_active: 1,
      version: 1,
      created_at: now,
      updated_at: now,
    })
    added++
  }
  return added
}

function readRule(r: InputReader): MappingRuleInput {
  const role = r.text('accountRole', { required: true }) ?? ''
  if (role && !isRole(role)) r.issues.push({ path: 'accountRole', message: __('geçersiz hesap rolü') })
  const eventType = r.text('eventType') ?? ''
  if (eventType && isRole(role) && !roleInfo(role).events.includes(eventType))
    r.issues.push({ path: 'eventType', message: __('bu rol seçilen olayda geçmez') })
  const optional = {
    partnerGroupId: r.text('partnerGroupId', { pattern: ID }),
    productCategoryId: r.text('productCategoryId', { pattern: ID }),
    taxId: r.text('taxId', { pattern: ID }),
    currencyCode: r.text('currencyCode', { pattern: /^[A-Z]{3}$/, patternMessage: __('üç harfli para birimi kodu') }),
    costCenterId: r.text('costCenterId', { pattern: ID }),
  }
  if (isRole(role))
    for (const [path, condition] of [
      ['partnerGroupId', 'partnerGroup'],
      ['productCategoryId', 'category'],
      ['taxId', 'tax'],
      ['currencyCode', 'currency'],
      ['costCenterId', 'costCenter'],
    ] as const)
      if (optional[path] && !roleInfo(role).conditions.includes(condition))
        r.issues.push({ path, message: __('"{label}" rolünde kullanılamaz', { label: roleInfo(role).label }) })
  return {
    accountRole: role,
    eventType,
    accountCode: r.text('accountCode', { required: true, max: 40 }) ?? '',
    priority: r.int('priority', { min: 0, max: 999 }) ?? 0,
    isActive: r.bool('isActive') ?? true,
    ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v)),
  }
}

export function mappingHandlers(deps: AccountingDeps) {
  const accountsById = async () => new Map((await deps.t.accounts.find({})).map((a) => [a.id, a]))

  /** Girdiyi satıra çevirir; hesap, koşul kayıtları ve çakışan kural denetlenir. */
  async function resolve(input: MappingRuleInput, id: string) {
    const account = await deps.t.accounts.findOne({ code: input.accountCode })
    const problem = accountProblem(account)
    if (problem) failOn([{ path: 'accountCode', message: problem }])
    const missing = async (path: string, value: string | undefined, load: () => Promise<Array<{ id: string }>>) =>
      value && !(await load()).some((x) => x.id === value) ? [{ path, message: __('kayıt bulunamadı') }] : []
    failOn([
      ...(await missing('partnerGroupId', input.partnerGroupId, () => deps.partners.groups())),
      ...(await missing('productCategoryId', input.productCategoryId, () => deps.products.categories())),
      ...(await missing('taxId', input.taxId, () => deps.refs.taxes())),
      ...(await missing('currencyCode', input.currencyCode, async () =>
        (await deps.refs.currencies()).map((c) => ({ id: c }))
      )),
      ...(await missing('costCenterId', input.costCenterId, () => deps.t.costCenters.find({}))),
    ])
    const values = {
      event_type: input.eventType ?? '',
      account_role: input.accountRole,
      partner_group_id: input.partnerGroupId ?? null,
      product_category_id: input.productCategoryId ?? null,
      tax_id: input.taxId ?? null,
      currency_code: input.currencyCode ?? null,
      cost_center_id: input.costCenterId ?? null,
      account_id: account!.id,
      priority: input.priority ?? 0,
      is_active: input.isActive === false ? 0 : 1,
    }
    if (values.is_active) {
      const accounts = await accountsById()
      const mine = toRule({ ...values, id } as MappingRuleRow, account!.code)
      for (const other of await deps.t.rules.find({ account_role: input.accountRole, is_active: 1 })) {
        const code = accounts.get(other.account_id)!.code
        if (other.id !== id && sameRule(mine, toRule(other, code)))
          failOn([
            { path: 'accountRole', message: __('aynı koşullarla {code} hesabına bir kural var; onu değiştirin ya da öncelik verin', { code }) },
          ])
      }
    }
    return { values, account: account! }
  }
  const load = async (id: string) => {
    const row = await deps.t.rules.lockForUpdate({ id })
    if (!row) throw new NotFoundError(__('Hesap belirleme kuralı bulunamadı.'))
    return row
  }

  const list: QueryHandlerRegistration<Record<string, never>, MappingRuleDto[]> = {
    query: ListMappingRules,
    access: MANAGE,
    async handle() {
      const accounts = await accountsById()
      return (await deps.t.rules.find({}))
        .map((r) => toDto(r, accounts.get(r.account_id)!))
        .sort(
          (a, b) =>
            ROLE_ORDER.indexOf(a.accountRole) - ROLE_ORDER.indexOf(b.accountRole) ||
            b.priority - a.priority ||
            a.accountCode.localeCompare(b.accountCode)
        )
    },
  }
  const lookups: QueryHandlerRegistration<Record<string, never>, MappingLookupsDto> = {
    query: GetMappingLookups,
    access: MANAGE,
    async handle() {
      const visible = async <T>(items: Promise<T[]>): Promise<T[]> => {
        try {
          return await items
        } catch (error) {
          if (error instanceof AuthorizationError) return []
          throw error
        }
      }
      const covered = new Set(
        (await deps.t.rules.find({ is_active: 1 })).filter(unconditional).map((r) => r.account_role)
      )
      const accounts = await deps.t.accounts.find({ is_postable: 1, is_active: 1 }, { orderBy: [['code', 'asc']] })
      const named = (items: Array<{ id: string; name: string }>) => items.map(({ id, name }) => ({ id, name }))
      return {
        roles: (ROLE_ORDER as AccountRole[]).map((role) => {
          const { label, events, conditions } = roleInfo(role)
          return { role, label, events, conditions, covered: covered.has(role) }
        }),
        accounts: accounts.map((a) => ({ code: a.code, name: a.name })),
        partnerGroups: named(await visible(deps.partners.groups())),
        categories: named(await visible(deps.products.categories())),
        taxes: named(await visible(deps.refs.taxes())),
        currencies: await visible(deps.refs.currencies()),
        costCenters: (await deps.t.costCenters.find({}, { orderBy: [['code', 'asc']] })).map((c) => ({
          id: c.id,
          name: `${c.code} ${c.name}`,
        })),
      }
    },
  }
  const create: CommandHandlerRegistration<MappingRuleInput, MappingRuleDto> = {
    command: CreateMappingRule,
    access: MANAGE,
    validate: validator(readRule),
    async handle(input, ctx) {
      const id = ctx.newId()
      const { values, account } = await resolve(input, id)
      const now = ctx.now().toISOString()
      const row = { id, company_id: ctx.companyId!, ...values, version: 1, created_at: now, updated_at: now }
      await deps.t.rules.insert(row)
      ctx.audit.resource(RULE_RESOURCE, id, { role: { after: row.account_role }, account: { after: account.code } })
      return toDto(row, account)
    },
  }
  const update: CommandHandlerRegistration<MappingRuleInput & Ref, MappingRuleDto> = {
    command: UpdateMappingRule,
    access: MANAGE,
    validate: validator((r) => ({ ...readRef(r), ...readRule(r) })),
    async handle(input, ctx) {
      const row = await load(input.id)
      const { values, account } = await resolve(input, row.id)
      const version = await deps.t.rules.updateVersioned({ id: row.id }, input.version, {
        ...values,
        updated_at: ctx.now().toISOString(),
      })
      const before = await deps.t.accounts.findOne({ id: row.account_id })
      ctx.audit.resource(RULE_RESOURCE, row.id, {
        role: { before: row.account_role, after: values.account_role },
        account: { before: before!.code, after: account.code },
        priority: { before: row.priority, after: values.priority },
        isActive: { before: row.is_active === 1, after: values.is_active === 1 },
      })
      return toDto({ ...row, ...values, version }, account)
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteMappingRule,
    access: MANAGE,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const row = await load(id)
      await deps.t.rules.delete({ id })
      ctx.audit.resource(RULE_RESOURCE, id, { role: { before: row.account_role } })
    },
  }
  const defaults: CommandHandlerRegistration<Record<string, never>, { added: number }> = {
    command: LoadDefaultMappingRules,
    access: MANAGE,
    handle: async (_input, ctx) => ({ added: await loadDefaultRules(deps, ctx) }),
  }
  return { queries: [list, lookups], commands: [create, update, remove, defaults] }
}
