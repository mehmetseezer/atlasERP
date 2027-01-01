/** Eşleştirme kuralları (Modül Kitapçığı finance, "Kurulum"): ekstre satırındaki metne göre cari, fiş ya da yok sayma önerisi. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type HandlerContext, type InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { CreateBankRule, DeleteBankRule, ListBankRules, UpdateBankRule, type BankRuleDto, type BankRuleInput } from '../contracts/index.ts'
import { purposeIssue, readPurpose } from './cash-entries.ts'
import type { FinanceDeps } from './deps.ts'
import { failOn, readId, readRef, validator, type Ref } from './documents.ts'
import { partnerNames } from './invoices.ts'
import type { BankRuleRow } from './rows.ts'

type BankRules = { readonly rules: readonly BankRuleDto[]; readonly partners: ReadonlyArray<{ readonly id: string; readonly code: string; readonly name: string }> }
const RECONCILE = { permission: 'finance.bank.reconcile' } as const

function readRule(r: InputReader): BankRuleInput {
  const choice = <T extends string>(path: string, values: readonly T[], fallback?: T): T => {
    const v = (r.text(path, { required: !fallback }) || fallback || values[0]) as T
    if (!values.includes(v)) r.issues.push({ path, message: __('geçersiz') })
    return v
  }
  const partnerId = readId(r, 'partnerId')
  const action = choice('action', ['partner', 'entry', 'ignore'])
  if (action === 'partner' && !partnerId) r.issues.push({ path: 'partnerId', message: __('zorunlu') })
  const direction = choice('direction', ['any', 'in', 'out'], 'any')
  const purpose = readPurpose(r)
  if (action === 'entry') for (const type of direction === 'any' ? (['in', 'out'] as const) : [direction]) r.issues.push(...purposeIssue(purpose, type))
  const pattern = r.text('pattern', { required: true, max: 120 }) ?? ''
  if (pattern && pattern.length < 3) r.issues.push({ path: 'pattern', message: __('en az 3 karakter olmalı') })
  return {
    field: choice('field', ['description', 'name', 'reference', 'iban']),
    pattern,
    direction,
    action,
    ...(action === 'partner' && partnerId ? { partnerId } : {}),
    ...(action === 'entry' && purpose ? { purpose } : {}),
    priority: r.int('priority', { min: 1, max: 9999 }) ?? 100,
    isActive: r.bool('isActive') ?? true,
  }
}

export function bankRuleQueryHandlers(deps: FinanceDeps) {
  const list: QueryHandlerRegistration<Record<string, never>, BankRules> = {
    query: ListBankRules,
    access: RECONCILE,
    async handle() {
      const rows = await deps.t.bankRules.find({}, { orderBy: [['priority', 'asc'], ['created_at', 'asc']] })
      const names = await partnerNames(deps, rows.flatMap((r) => (r.partner_id ? [r.partner_id] : [])))
      return { rules: rows.map((r) => toRule(r, names.get(r.partner_id)?.name ?? '')), partners: await deps.partners.list() }
    },
  }
  return [list]
}
const toRule = (r: BankRuleRow, partnerName: string): BankRuleDto => ({
  id: r.id,
  field: r.field,
  pattern: r.pattern,
  direction: r.direction,
  action: r.action,
  partnerId: r.partner_id,
  partnerName,
  purpose: r.purpose,
  priority: r.priority,
  isActive: r.is_active === 1,
  version: r.version,
})

export function bankRuleCommandHandlers(deps: FinanceDeps) {
  async function save(ctx: HandlerContext, input: BankRuleInput & Partial<Ref>): Promise<BankRuleDto> {
    const before = input.id ? await deps.t.bankRules.lockForUpdate({ id: input.id }) : undefined
    if (input.id && !before) throw new NotFoundError(__('Kural bulunamadı.'))
    const partner = input.partnerId ? await deps.partners.get(input.partnerId) : undefined
    if (input.partnerId && !partner) failOn([{ path: 'partnerId', message: __('cari bulunamadı') }])
    const now = ctx.now().toISOString()
    const values = {
      priority: input.priority!,
      field: input.field,
      pattern: input.pattern,
      direction: input.direction!,
      action: input.action,
      partner_id: input.partnerId ?? '',
      purpose: input.purpose ?? ('' as const),
      is_active: input.isActive ? 1 : 0,
      updated_at: now,
    }
    const id = before?.id ?? ctx.newId()
    if (before) await deps.t.bankRules.updateVersioned({ id }, input.version!, values)
    else await deps.t.bankRules.insert({ id, company_id: ctx.companyId!, ...values, version: 1, created_at: now })
    ctx.audit.resource('finance.bank-rule', id)
    return toRule((await deps.t.bankRules.findOne({ id }))!, partner?.name ?? '')
  }
  const create: CommandHandlerRegistration<BankRuleInput, BankRuleDto> = {
    command: CreateBankRule,
    access: RECONCILE,
    validate: validator(readRule),
    handle: (input, ctx) => save(ctx, input),
  }
  const update: CommandHandlerRegistration<BankRuleInput & Ref, BankRuleDto> = {
    command: UpdateBankRule,
    access: RECONCILE,
    validate: validator((r) => ({ ...readRule(r), ...readRef(r) })),
    handle: (input, ctx) => save(ctx, input),
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteBankRule,
    access: RECONCILE,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle({ id }, ctx) {
      if (!(await deps.t.bankRules.delete({ id }))) throw new NotFoundError(__('Kural bulunamadı.'))
      ctx.audit.resource('finance.bank-rule', id)
    },
  }
  return [create, update, remove]
}
