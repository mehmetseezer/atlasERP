import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ApproveRequest,
  CreateApprovalRule,
  GetApprovalRequest,
  GetApprovalRule,
  ListApprovalRequests,
  ListApprovalRules,
  ListRoles,
  ListUsers,
  RejectRequest,
  UpdateApprovalRule,
  WithdrawApproval,
  type ApprovalRuleDto,
  type ApprovalStatusDto,
  type ApproverTypeDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const APPROVER_TYPE_LABELS: Record<ApproverTypeDto, string> = translated({
  user: 'Tek kişi',
  role_any: 'Roldeki herhangi biri',
  role_all: 'Roldeki herkes',
})
const APPROVAL_STATUS_LABELS: Record<ApprovalStatusDto, string> = translated({
  pending: 'Onay bekliyor',
  approved: 'Onaylandı',
  rejected: 'Reddedildi',
  withdrawn: 'Geri çekildi',
})

const READ_ALL = 'base.approval.read-all'
const RULE_MANAGE = 'base.approval-rule.manage'
const STEP_SLOTS = 5

export const STATUS_BADGES: Record<ApprovalStatusDto, { text: string; variant: string }> = {
  pending: { get text() { return APPROVAL_STATUS_LABELS.pending }, variant: 'warning' },
  approved: { get text() { return APPROVAL_STATUS_LABELS.approved }, variant: 'success' },
  rejected: { get text() { return APPROVAL_STATUS_LABELS.rejected }, variant: 'danger' },
  withdrawn: { get text() { return APPROVAL_STATUS_LABELS.withdrawn }, variant: 'neutral' },
}

const ACTION_LABELS: Record<string, string> = translated({ approve: 'Onayladı', reject: 'Reddetti', withdraw: 'Geri çekti' })

const localTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('tr-TR', {
        timeZone: 'Europe/Istanbul',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '–'

/** 150000.5 → 150.000,50 TRY */
export const money = (amount: string | null, currency: string | null) => {
  if (amount === null) return '–'
  const [whole, frac = ''] = amount.replace('-', '').split('.')
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${amount.startsWith('-') ? '-' : ''}${grouped},${(frac + '00').slice(0, 2)}${currency ? ' ' + currency : ''}`
}

const SCOPES = translated([
  { scope: 'to-me', label: 'Onayımı bekleyenler' },
  { scope: 'mine', label: 'Taleplerim' },
  { scope: 'all', label: 'Tüm talepler' },
] as const)

// --- Talepler --------------------------------------------------------------------------------

export async function requests(ctx: HttpRequestContext): Promise<HttpResponse> {
  const readAll = await ctx.can(READ_ALL)
  const requested = typeof ctx.query.scope === 'string' ? ctx.query.scope : 'to-me'
  const scope = (SCOPES.find((s) => s.scope === requested && (s.scope !== 'all' || readAll)) ?? SCOPES[0]).scope
  const list = await ctx.queries.ask(ListApprovalRequests, { scope })
  return respond.view('base::approvals/index', {
    scope,
    title: SCOPES.find((s) => s.scope === scope)!.label,
    tabs: SCOPES.filter((s) => s.scope !== 'all' || readAll).map((s) => ({
      label: s.label,
      href: `${ctx.url('approvals.index')}?scope=${s.scope}`,
      active: s.scope === scope,
    })),
    rows: list.map((r) => ({
      ...r,
      amountText: money(r.amount, r.currency),
      when: localTime(r.requestedAt),
      badge: STATUS_BADGES[r.status],
      href: ctx.url('approvals.show', { id: r.id }),
      fact: JSON.stringify({
        title: r.title,
        href: ctx.url('approvals.show', { id: r.id }),
        items: [
          { label: __('Talep no'), value: r.no },
          { label: __('Belge'), value: r.documentNo },
          { label: __('Tutar'), value: money(r.amount, r.currency) },
          { label: __('Kural'), value: r.ruleName },
          { label: __('Adım'), value: `${r.step}/${r.stepCount}` },
          { label: __('Talep eden'), value: r.requestedByName },
        ],
      }),
    })),
    canManageRules: await ctx.can(RULE_MANAGE),
    links: { rules: ctx.url('approval-rules.index') },
  })
}

async function requestView(
  ctx: HttpRequestContext,
  id: string,
  extra: { failure?: FormFailure; saved?: string; comment?: string } = {},
  status?: number
): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetApprovalRequest, { id })
  return respond.view(
    'base::approvals/show',
    {
      request: r,
      badge: STATUS_BADGES[r.status],
      amountText: money(r.amount, r.currency),
      requestedAt: localTime(r.requestedAt),
      decidedAt: localTime(r.decidedAt),
      approverTypeLabels: APPROVER_TYPE_LABELS,
      actions: r.actions.map((a) => ({
        ...a,
        // Vekâleten yapılan işlem geçmişte açıkça görünür (kabul kriteri 5).
        who: a.onBehalfOfName ? `${a.userName} (vekâleten: ${a.onBehalfOfName})` : a.userName,
        label: ACTION_LABELS[a.action] ?? a.action,
        when: localTime(a.at),
      })),
      comment: extra.comment ?? '',
      ...extra,
      links: {
        index: ctx.url('approvals.index'),
        approve: ctx.url('approvals.approve', { id }),
        reject: ctx.url('approvals.reject', { id }),
        withdraw: ctx.url('approvals.withdraw', { id }),
      },
    },
    status
  )
}

export async function requestShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const saved = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
  const messages: Record<string, string> = {
    approve: __('Onayınız kaydedildi.'),
    reject: __('Talep reddedildi.'),
    withdraw: __('Talep geri çekildi.'),
  }
  return requestView(ctx, ctx.params.id!, messages[saved] ? { saved: messages[saved] } : {})
}

function decision(kind: 'approve' | 'reject' | 'withdraw') {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const id = ctx.params.id!
    const comment = str(ctx.body.comment)
    try {
      if (kind === 'approve') await ctx.commands.dispatch(ApproveRequest, { id, comment })
      else if (kind === 'reject') await ctx.commands.dispatch(RejectRequest, { id, comment })
      else await ctx.commands.dispatch(WithdrawApproval, { id, comment })
      return respond.redirect(`${ctx.url('approvals.show', { id })}?saved=${kind}`)
    } catch (error) {
      const failure = formFailure(error)
      if (kind === 'reject' && failure.fields.comment) {
        return requestView(
          ctx,
          id,
          { failure: { message: __('Ret için gerekçe yazın.'), fields: failure.fields }, comment },
          422
        )
      }
      return requestView(ctx, id, { failure, comment }, 422)
    }
  }
}

export const requestApprove = decision('approve')
export const requestReject = decision('reject')
export const requestWithdraw = decision('withdraw')

// --- Kurallar --------------------------------------------------------------------------------

export async function rules(ctx: HttpRequestContext): Promise<HttpResponse> {
  const list = await ctx.queries.ask(ListApprovalRules, {})
  return respond.view('base::approvals/rules/index', {
    rows: list.map((r) => ({
      ...r,
      condition: conditionText(r),
      stepsText: r.steps.map((s) => s.approverName).join(' → '),
      href: ctx.url('approval-rules.show', { id: r.id }),
    })),
    links: { create: ctx.url('approval-rules.create') },
  })
}

function conditionText(r: Pick<ApprovalRuleDto, 'minAmount' | 'maxAmount' | 'currency'>): string {
  if (r.minAmount && r.maxAmount) return __('{currency} – {currency2} altı', { currency: money(r.minAmount, r.currency), currency2: money(r.maxAmount, r.currency) })
  if (r.minAmount) return __('{currency} ve üstü', { currency: money(r.minAmount, r.currency) })
  if (r.maxAmount) return __('{currency} altı', { currency: money(r.maxAmount, r.currency) })
  return r.currency ? __('Her tutar ({currency})', { currency: r.currency }) : __('Her belge')
}

type StepValue = { approver: string; mode: string }
type RuleValues = {
  name: string
  documentType: string
  priority: string
  minAmount: string
  maxAmount: string
  currency: string
  isActive: boolean
  steps: StepValue[]
}

function slots(steps: StepValue[]): StepValue[] {
  const out = steps.slice(0, STEP_SLOTS)
  while (out.length < STEP_SLOTS) out.push({ approver: '', mode: 'role_any' })
  return out
}

function readValues(ctx: HttpRequestContext): RuleValues {
  const raw = ctx.body.steps
  const items: unknown[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : []
  return {
    name: str(ctx.body.name),
    documentType: str(ctx.body.documentType),
    priority: str(ctx.body.priority),
    minAmount: str(ctx.body.minAmount),
    maxAmount: str(ctx.body.maxAmount),
    currency: str(ctx.body.currency).toUpperCase(),
    isActive: str(ctx.body.isActive) === 'true',
    steps: items.map((item) => {
      const v = (item ?? {}) as Record<string, unknown>
      return { approver: str(v.approver), mode: str(v.mode) || 'role_any' }
    }),
  }
}

/** Form satırı (u:ID / r:ID + mod) → komut adımı. Boş satırlar atlanır. */
function toSteps(steps: StepValue[]) {
  return steps
    .filter((s) => s.approver)
    .map((s) => ({
      approverType: (s.approver.startsWith('u:')
        ? 'user'
        : s.mode === 'role_all'
          ? 'role_all'
          : 'role_any') as ApproverTypeDto,
      approverId: s.approver.slice(2),
    }))
}

function toCommand(v: RuleValues) {
  return {
    name: v.name,
    documentType: v.documentType,
    priority: v.priority === '' ? (undefined as unknown as number) : Number(v.priority),
    minAmount: v.minAmount || null,
    maxAmount: v.maxAmount || null,
    currency: v.currency || null,
    isActive: v.isActive,
    steps: toSteps(v.steps),
  }
}

/** Komut hata yolları steps[0].approverId → formdaki satır alanı. */
function mapFailure(failure: FormFailure, steps: StepValue[]): FormFailure {
  const fields: Record<string, string> = {}
  const filled = steps.map((s, i) => (s.approver ? i : -1)).filter((i) => i >= 0)
  for (const [key, message] of Object.entries(failure.fields)) {
    const m = /^steps\[(\d+)\]/.exec(key)
    if (m) fields[`steps.${filled[Number(m[1])] ?? 0}`] = message
    else fields[key] = message
  }
  return { message: failure.message, fields }
}

async function ruleForm(
  ctx: HttpRequestContext,
  values: RuleValues,
  extra: { rule?: ApprovalRuleDto; failure?: FormFailure; saved?: string } = {},
  status?: number
): Promise<HttpResponse> {
  const [users, roles] = await Promise.all([ctx.queries.ask(ListUsers, {}), ctx.queries.ask(ListRoles, {})])
  const approverOptions = [
    { value: '', label: '—' },
    ...roles.map((r) => ({ value: `r:${r.id}`, label: __('Rol · {name}', { name: r.name }) })),
    ...users.map((u) => ({ value: `u:${u.id}`, label: __('Kullanıcı · {name}', { name: u.name }) })),
  ]
  return respond.view(
    'base::approvals/rules/form',
    {
      values: { ...values, steps: slots(values.steps) },
      approverOptions,
      modeOptions: [
        { value: 'role_any', label: APPROVER_TYPE_LABELS.role_any },
        { value: 'role_all', label: APPROVER_TYPE_LABELS.role_all },
      ],
      condition: extra.rule ? conditionText(extra.rule) : '',
      ...extra,
      links: {
        index: ctx.url('approval-rules.index'),
        action: extra.rule ? ctx.url('approval-rules.update', { id: extra.rule.id }) : ctx.url('approval-rules.store'),
      },
    },
    status
  )
}

const ruleValues = (rule: ApprovalRuleDto): RuleValues => ({
  name: rule.name,
  documentType: rule.documentType,
  priority: String(rule.priority),
  minAmount: rule.minAmount ?? '',
  maxAmount: rule.maxAmount ?? '',
  currency: rule.currency ?? '',
  isActive: rule.isActive,
  steps: rule.steps.map((s) => ({
    approver: `${s.approverType === 'user' ? 'u' : 'r'}:${s.approverId}`,
    mode: s.approverType === 'role_all' ? 'role_all' : 'role_any',
  })),
})

export async function ruleCreate(ctx: HttpRequestContext): Promise<HttpResponse> {
  return ruleForm(ctx, {
    name: '',
    documentType: '',
    priority: '100',
    minAmount: '',
    maxAmount: '',
    currency: 'TRY',
    isActive: true,
    steps: [],
  })
}

export async function ruleStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = readValues(ctx)
  try {
    const rule = await ctx.commands.dispatch(CreateApprovalRule, toCommand(values))
    return respond.redirect(`${ctx.url('approval-rules.show', { id: rule.id })}?saved=1`)
  } catch (error) {
    return ruleForm(ctx, values, { failure: mapFailure(formFailure(error), values.steps) }, 422)
  }
}

export async function ruleShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const rule = await ctx.queries.ask(GetApprovalRule, { id: ctx.params.id! })
  return ruleForm(ctx, ruleValues(rule), {
    rule,
    ...(ctx.query.saved === '1' ? { saved: __('Onay kuralı kaydedildi.') } : {}),
  })
}

export async function ruleUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const values = readValues(ctx)
  try {
    await ctx.commands.dispatch(UpdateApprovalRule, {
      ...toCommand(values),
      id,
      version: Number(str(ctx.body.version)),
    })
    return respond.redirect(`${ctx.url('approval-rules.show', { id })}?saved=1`)
  } catch (error) {
    const rule = await ctx.queries.ask(GetApprovalRule, { id })
    return ruleForm(ctx, values, { rule, failure: mapFailure(formFailure(error), values.steps) }, 422)
  }
}
