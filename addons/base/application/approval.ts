/**
 * Onay motoru (Modül Kitapçığı 5.3; base kural 8, MVP: sıralı adım, rol, tutar koşulu).
 * Kural seçimi ve adım hesabı domain/approval.ts içinde; burada tablo erişimi, olaylar ve bildirimler.
 */
import { AuthorizationError, ConflictError, DomainError, NotFoundError, ValidationError, __, sourceText, translateStored } from '@atlas/kernel'
import type { CommandHandlerRegistration, HandlerContext, QueryHandlerRegistration, ScopedTable } from '@atlas/sdk'
import {
  ApprovalGrantedV1,
  ApprovalRejectedV1,
  ApprovalRequestedV1,
  ApprovalWithdrawnV1,
  ApproveRequest,
  CancelApproval,
  CreateApprovalRule,
  GetApprovalRequest,
  GetApprovalRule,
  ListApprovalRequests,
  ListApprovalRules,
  RejectRequest,
  RequestApproval,
  UpdateApprovalRule,
  WithdrawApproval,
  type ApprovalActionDto,
  type ApprovalRequestDetailDto,
  type ApprovalRequestDto,
  type ApprovalRuleDto,
  type ApprovalRuleInput,
  type ApprovalStatusDto,
  type RequestApprovalInput,
  type RequestApprovalResult,
} from '../contracts/index.ts'
import {
  ACT_DENIAL_MESSAGES,
  APPROVER_TYPES,
  DOCUMENT_TYPE,
  canAct,
  isDecimal,
  pickActor,
  selectRule,
  stepComplete,
  toScaled,
  type ApprovalStatus,
  type ApproverType,
} from '../domain/approval.ts'
import { delegatesOf, delegatorsOf, today, type DelegationRow } from './delegation.ts'
import type { RoleRow, UserCompanyRow, UserRoleRow, UserRow } from './ports/identity-store.ts'
import { ID, InputReader } from './validate.ts'
import { APPROVAL_SEQUENCE } from './system.ts'

export type ApprovalRuleRow = {
  id: string
  name: string
  document_type: string
  priority: number
  min_amount: string | null
  max_amount: string | null
  currency: string | null
  is_active: number
  version: number
  created_at: string
  updated_at: string
}
export type ApprovalRuleStepRow = { rule_id: string; step: number; approver_type: string; approver_id: string }
export type ApprovalRequestRow = {
  id: string
  no: string
  document_type: string
  document_id: string
  document_no: string
  title: string
  amount: string | null
  currency: string | null
  link: string | null
  rule_id: string
  rule_name: string
  step: number
  step_count: number
  status: string
  requested_by: string
  requested_at: string
  decided_at: string | null
  version: number
}
export type ApprovalRequestApproverRow = {
  request_id: string
  step: number
  approver_type: string
  approver_ref: string
  user_id: string
}
export type ApprovalActionRow = {
  id: string
  request_id: string
  step: number
  user_id: string
  on_behalf_of: string | null
  action: string
  comment: string
  created_at: string
}

export interface ApprovalDeps {
  readonly rules: ScopedTable<ApprovalRuleRow>
  readonly ruleSteps: ScopedTable<ApprovalRuleStepRow>
  readonly requests: ScopedTable<ApprovalRequestRow>
  readonly approvers: ScopedTable<ApprovalRequestApproverRow>
  readonly actions: ScopedTable<ApprovalActionRow>
  /** Vekâletler (iş kuralı 9) */
  readonly delegations: ScopedTable<DelegationRow>
  readonly users: ScopedTable<UserRow>
  readonly userCompanies: ScopedTable<UserCompanyRow>
  readonly roles: ScopedTable<RoleRow>
  readonly userRoles: ScopedTable<UserRoleRow>
  /** Kullanıcının şirketteki izinleri ('*' hepsi). */
  readonly permissionsOf: (userId: string, companyId: string) => Promise<readonly string[]>
}

const RULE_MANAGE = { permission: 'base.approval-rule.manage' } as const
const APPROVAL_READ = { permission: 'base.approval.read' } as const
const READ_ALL = 'base.approval.read-all'
const CURRENCY = /^[A-Z]{3}$/
const STATUSES: readonly ApprovalStatusDto[] = ['pending', 'approved', 'rejected', 'withdrawn']

const ruleNotFound = (id: string) => new NotFoundError(__('Onay kuralı bulunamadı.'), { details: { id } })
const requestNotFound = (id: string) => new NotFoundError(__('Onay talebi bulunamadı.'), { details: { id } })

function userId(ctx: Pick<HandlerContext, 'principal'>): string {
  const id = ctx.principal?.userId
  if (!id) throw new AuthorizationError(__('Onay işlemleri yalnızca kullanıcı oturumuyla yapılabilir.'))
  return id
}

async function canReadAll(deps: ApprovalDeps, ctx: Pick<HandlerContext, 'principal' | 'companyId'>): Promise<boolean> {
  if (ctx.principal?.kind === 'system') return true
  const id = ctx.principal?.userId
  if (!id || !ctx.companyId) return false
  const granted = await deps.permissionsOf(id, ctx.companyId)
  return granted.includes(READ_ALL) || granted.includes('*')
}

async function nameMaps(deps: ApprovalDeps) {
  const users = new Map((await deps.users.find()).map((u) => [u.id, u.name]))
  const roles = new Map((await deps.roles.find()).map((r) => [r.id, r.name]))
  return {
    user: (id: string) => users.get(id) ?? id,
    role: (id: string) => roles.get(id) ?? id,
    approver: (type: string, id: string) => (type === 'user' ? (users.get(id) ?? id) : (roles.get(id) ?? id)),
  }
}

async function toRuleDto(deps: ApprovalDeps, row: ApprovalRuleRow): Promise<ApprovalRuleDto> {
  const names = await nameMaps(deps)
  const steps = await deps.ruleSteps.find({ rule_id: row.id }, { orderBy: [['step', 'asc']] })
  return {
    id: row.id,
    name: row.name,
    documentType: row.document_type,
    priority: row.priority,
    minAmount: row.min_amount,
    maxAmount: row.max_amount,
    currency: row.currency,
    isActive: row.is_active === 1,
    version: row.version,
    steps: steps.map((s) => ({
      step: s.step,
      approverType: s.approver_type as ApproverType,
      approverId: s.approver_id,
      approverName: names.approver(s.approver_type, s.approver_id),
    })),
  }
}

function toRequestDto(row: ApprovalRequestRow, names: Awaited<ReturnType<typeof nameMaps>>): ApprovalRequestDto {
  return {
    id: row.id,
    no: row.no,
    documentType: row.document_type,
    documentId: row.document_id,
    documentNo: translateStored(row.document_no),
    title: translateStored(row.title),
    amount: row.amount,
    currency: row.currency,
    link: row.link,
    ruleId: row.rule_id,
    ruleName: row.rule_name,
    step: row.step,
    stepCount: row.step_count,
    status: row.status as ApprovalStatusDto,
    requestedBy: row.requested_by,
    requestedByName: names.user(row.requested_by),
    requestedAt: row.requested_at,
    decidedAt: row.decided_at,
  }
}

function readRuleInput(input: unknown): ApprovalRuleInput {
  const r = new InputReader(input)
  const name = r.text('name', { required: true, max: 120 }) ?? ''
  const documentType =
    r.text('documentType', {
      required: true,
      max: 80,
      pattern: DOCUMENT_TYPE,
      patternMessage: __('modül.belge biçiminde olmalı (ör. sales.order)'),
    }) ?? ''
  const priority = r.int('priority', { required: true, min: 1, max: 9999 }) ?? 100
  const amount = (path: string) => {
    const v = r.text(path, { max: 20 })
    if (!v) return null
    const normalized = v.replace(',', '.')
    if (!isDecimal(normalized) || normalized.startsWith('-')) {
      r.issues.push({ path, message: __('en çok 4 ondalıklı pozitif tutar olmalı') })
      return null
    }
    return normalized
  }
  const minAmount = amount('minAmount')
  const maxAmount = amount('maxAmount')
  if (minAmount && maxAmount && toScaled(minAmount) >= toScaled(maxAmount)) {
    r.issues.push({ path: 'maxAmount', message: __('alt sınırdan büyük olmalı') })
  }
  const currency = r.text('currency', { max: 3, pattern: CURRENCY, patternMessage: __('ISO 4217 kodu olmalı') }) || null
  if ((minAmount || maxAmount) && !currency) r.issues.push({ path: 'currency', message: __('tutar koşulu için zorunlu') })
  const isActive = r.bool('isActive') ?? true
  const raw = input && typeof input === 'object' ? (input as { steps?: unknown }).steps : undefined
  const steps: Array<{ approverType: ApproverType; approverId: string }> = []
  if (!Array.isArray(raw) || raw.length === 0) r.issues.push({ path: 'steps', message: __('en az bir adım gerekli') })
  else if (raw.length > 10) r.issues.push({ path: 'steps', message: __('en çok 10 adım olabilir') })
  else
    for (const [i, item] of raw.entries()) {
      const s = new InputReader(item)
      const approverType = s.text('approverType', { required: true }) ?? ''
      if (approverType && !APPROVER_TYPES.includes(approverType as ApproverType)) {
        s.issues.push({ path: 'approverType', message: __('geçersiz onaylayıcı türü') })
      }
      const approverId = s.text('approverId', { required: true, max: 64, pattern: ID }) ?? ''
      r.absorb(`steps[${i}]`, s)
      steps.push({ approverType: approverType as ApproverType, approverId })
    }
  r.done()
  return { name, documentType, priority, minAmount, maxAmount, currency, isActive, steps }
}

async function checkApprovers(deps: ApprovalDeps, companyId: string, steps: ApprovalRuleInput['steps']) {
  const issues: { path: string; message: string }[] = []
  for (const [i, s] of steps.entries()) {
    if (s.approverType === 'user') {
      const member = await deps.userCompanies.findOne({ user_id: s.approverId, company_id: companyId })
      if (!member) issues.push({ path: `steps[${i}].approverId`, message: __('şirkette böyle bir kullanıcı yok') })
    } else {
      const role = await deps.roles.findOne({ id: s.approverId, company_id: companyId })
      if (!role) issues.push({ path: `steps[${i}].approverId`, message: __('şirkette böyle bir rol yok') })
    }
  }
  if (issues.length) throw new ValidationError(__('Lütfen işaretli alanları düzeltin.'), issues)
}

async function writeSteps(deps: ApprovalDeps, ruleId: string, steps: ApprovalRuleInput['steps']) {
  await deps.ruleSteps.delete({ rule_id: ruleId })
  for (const [i, s] of steps.entries()) {
    await deps.ruleSteps.insert({
      rule_id: ruleId,
      step: i + 1,
      approver_type: s.approverType,
      approver_id: s.approverId,
    })
  }
}

/** Adımın etkin kullanıcıları (talep sahibi hariç). */
async function resolveApprovers(
  deps: ApprovalDeps,
  companyId: string,
  type: ApproverType,
  ref: string,
  requester: string
): Promise<string[]> {
  let ids: string[]
  if (type === 'user') {
    const member = await deps.userCompanies.findOne({ user_id: ref, company_id: companyId })
    ids = member ? [ref] : []
  } else {
    ids = (await deps.userRoles.find({ role_id: ref, company_id: companyId })).map((r) => r.user_id)
  }
  const active = new Set((await deps.users.find({ is_active: 1 })).map((u) => u.id))
  return [...new Set(ids)].filter((id) => id !== requester && active.has(id)).sort()
}

async function stepState(deps: ApprovalDeps, request: ApprovalRequestRow, step: number) {
  const approvers = await deps.approvers.find({ request_id: request.id, step })
  // Vekâleten verilen onay asıl onaylayıcı adına sayılır.
  const approvedBy = (await deps.actions.find({ request_id: request.id, step, action: 'approve' })).map(
    (a) => a.on_behalf_of ?? a.user_id
  )
  return {
    approverType: (approvers[0]?.approver_type ?? 'user') as ApproverType,
    approvers: approvers.map((a) => a.user_id),
    approvedBy,
  }
}

async function notifyStep(
  deps: ApprovalDeps,
  ctx: HandlerContext,
  request: ApprovalRequestRow,
  approverIds: readonly string[]
) {
  // Vekiller de bildirim alır; asıl onaylayıcılar almaya devam eder (iş kuralı 9).
  const delegates = await delegatesOf(deps.delegations, approverIds, request.document_type, today(ctx))
  await ctx.notifications.notify([...approverIds, ...delegates], {
    kind: 'base.approval-requested',
    title: sourceText('Onayınız bekleniyor: {title}', { title: request.title }),
    body: sourceText('{document_no} · adım {step}/{step_count}', { document_no: request.document_no, step: request.step, step_count: request.step_count }),
    link: `/base/approvals/${request.id}`,
    resource: { type: 'approval-request', id: request.id },
    mandatory: true,
  })
}

function eventBase(request: ApprovalRequestRow, companyId: string) {
  return {
    requestId: request.id,
    companyId,
    documentType: request.document_type,
    documentId: request.document_id,
    documentNo: request.document_no,
    requestedBy: request.requested_by,
  }
}

/** Oturumdaki kullanıcı bu adımda kim olarak işlem yapar (kendisi ya da vekâleten). */
async function actorFor(
  deps: ApprovalDeps,
  ctx: Pick<HandlerContext, 'now'>,
  row: ApprovalRequestRow,
  me: string,
  step: { approvers: readonly string[]; approvedBy: readonly string[]; approverType: ApproverType }
) {
  const principals = step.approvers.includes(me)
    ? new Set<string>()
    : await delegatorsOf(deps.delegations, me, row.document_type, today(ctx))
  return pickActor(me, step, principals)
}

/** canAct + vekil kendi belgesini de onaylayamaz. */
function denialFor(row: ApprovalRequestRow, me: string, as: string, step: Parameters<typeof canAct>[0]['step']) {
  if (row.requested_by === me && row.status === 'pending') return 'own-document' as const
  return canAct({ status: row.status as ApprovalStatus, requestedBy: row.requested_by, userId: as, step })
}

async function lockPending(deps: ApprovalDeps, id: string): Promise<ApprovalRequestRow> {
  const row = await deps.requests.lockForUpdate({ id })
  if (!row) throw requestNotFound(id)
  return row
}

async function loadDto(deps: ApprovalDeps, id: string): Promise<ApprovalRequestDto> {
  const row = await deps.requests.findOne({ id })
  if (!row) throw requestNotFound(id)
  return toRequestDto(row, await nameMaps(deps))
}

export function approvalQueryHandlers(deps: ApprovalDeps) {
  const listRules: QueryHandlerRegistration<Record<string, never>, ApprovalRuleDto[]> = {
    query: ListApprovalRules,
    access: RULE_MANAGE,
    async handle() {
      const rows = await deps.rules.find(
        {},
        {
          orderBy: [
            ['document_type', 'asc'],
            ['priority', 'asc'],
          ],
        }
      )
      const out: ApprovalRuleDto[] = []
      for (const row of rows) out.push(await toRuleDto(deps, row))
      return out
    },
  }

  const getRule: QueryHandlerRegistration<{ id: string }, ApprovalRuleDto> = {
    query: GetApprovalRule,
    access: RULE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await deps.rules.findOne({ id: input.id })
      if (!row) throw ruleNotFound(input.id)
      return toRuleDto(deps, row)
    },
  }

  const listRequests: QueryHandlerRegistration<
    { readonly status?: ApprovalStatusDto; readonly scope?: 'all' | 'mine' | 'to-me' },
    ApprovalRequestDto[]
  > = {
    query: ListApprovalRequests,
    access: APPROVAL_READ,
    validate(input) {
      const r = new InputReader(input)
      const status = r.text('status') || undefined
      if (status && !STATUSES.includes(status as ApprovalStatusDto))
        r.issues.push({ path: 'status', message: __('geçersiz') })
      const scope = r.text('scope') || 'to-me'
      if (!['all', 'mine', 'to-me'].includes(scope)) r.issues.push({ path: 'scope', message: __('geçersiz') })
      r.done()
      return { ...(status ? { status: status as ApprovalStatusDto } : {}), scope: scope as 'all' | 'mine' | 'to-me' }
    },
    async handle(input, ctx) {
      const me = userId(ctx)
      const names = await nameMaps(deps)
      const order = { orderBy: [['requested_at', 'desc'] as ['requested_at', 'desc']] }
      let rows: ApprovalRequestRow[]
      if (input.scope === 'all') {
        if (!(await canReadAll(deps, ctx))) throw new AuthorizationError(__('Bütün onay taleplerini görme izniniz yok.'))
        rows = await deps.requests.find(input.status ? { status: input.status } : {}, order)
      } else if (input.scope === 'mine') {
        rows = await deps.requests.find({ requested_by: me, ...(input.status ? { status: input.status } : {}) }, order)
      } else {
        // Onayımı bekleyenler: şu anki adımın onaylayıcısıyım ve henüz onay vermedim.
        // Vekâlet: vekâlet verenlerin bekleyen talepleri de listelenir (iş kuralı 9).
        const pending = await deps.requests.find({ status: 'pending' }, order)
        const day = today(ctx)
        const delegations = (await deps.delegations.find({ delegate_id: me })).length > 0
        const out: ApprovalRequestRow[] = []
        for (const r of pending) {
          if (r.requested_by === me) continue
          const step = await stepState(deps, r, r.step)
          const principals = step.approvers.includes(me)
            ? new Set<string>()
            : delegations
              ? await delegatorsOf(deps.delegations, me, r.document_type, day)
              : new Set<string>()
          const { as } = pickActor(me, step, principals)
          if (step.approvers.includes(as) && !step.approvedBy.includes(as)) out.push(r)
        }
        rows = out
      }
      return rows.map((row) => toRequestDto(row, names))
    },
  }

  const getRequest: QueryHandlerRegistration<{ id: string }, ApprovalRequestDetailDto> = {
    query: GetApprovalRequest,
    access: APPROVAL_READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const me = userId(ctx)
      const row = await deps.requests.findOne({ id: input.id })
      if (!row) throw requestNotFound(input.id)
      const allApprovers = await deps.approvers.find({ request_id: row.id }, { orderBy: [['step', 'asc']] })
      const principals = await delegatorsOf(deps.delegations, me, row.document_type, today(ctx))
      const involved =
        row.requested_by === me || allApprovers.some((a) => a.user_id === me || principals.has(a.user_id))
      // Talebi yalnızca sahibi, onaylayıcıları ve "tümünü görme" izni olanlar açabilir.
      if (!involved && !(await canReadAll(deps, ctx))) throw requestNotFound(input.id)
      const names = await nameMaps(deps)
      const actions = await deps.actions.find({ request_id: row.id }, { orderBy: [['created_at', 'asc']] })
      const approvedAt = new Set(
        actions.filter((a) => a.action === 'approve').map((a) => `${a.step}|${a.on_behalf_of ?? a.user_id}`)
      )
      const steps: Array<ApprovalRequestDetailDto['steps'][number]> = []
      for (let step = 1; step <= row.step_count; step++) {
        const list = allApprovers.filter((a) => a.step === step)
        const first = list[0]
        const state =
          step < row.step || row.status === 'approved'
            ? 'done'
            : step === row.step && row.status === 'pending'
              ? 'current'
              : row.status === 'pending'
                ? 'waiting'
                : 'skipped'
        steps.push({
          step,
          approverType: (first?.approver_type ?? 'user') as ApproverType,
          approverId: first?.approver_ref ?? '',
          approverName: first ? names.approver(first.approver_type, first.approver_ref) : '',
          approvers: list.map((a) => ({
            id: a.user_id,
            name: names.user(a.user_id),
            approved: approvedAt.has(`${step}|${a.user_id}`),
          })),
          state,
        })
      }
      const current = await stepState(deps, row, row.step)
      const { as } = pickActor(me, current, principals)
      const denial = denialFor(row, me, as, current)
      return {
        ...toRequestDto(row, names),
        steps,
        actions: actions.map((a): ApprovalActionDto => ({
          step: a.step,
          userId: a.user_id,
          userName: names.user(a.user_id),
          onBehalfOf: a.on_behalf_of,
          onBehalfOfName: a.on_behalf_of ? names.user(a.on_behalf_of) : null,
          action: a.action as ApprovalActionDto['action'],
          comment: a.comment,
          at: a.created_at,
        })),
        canAct: denial === null,
        cannotActReason: denial ? ACT_DENIAL_MESSAGES[denial] : null,
        canWithdraw: row.status === 'pending' && row.requested_by === me,
      }
    },
  }

  return [listRules, getRule, listRequests, getRequest]
}

export function approvalCommandHandlers(deps: ApprovalDeps) {
  const createRule: CommandHandlerRegistration<ApprovalRuleInput, ApprovalRuleDto> = {
    command: CreateApprovalRule,
    access: RULE_MANAGE,
    validate: readRuleInput,
    async handle(input, ctx) {
      await checkApprovers(deps, ctx.companyId!, input.steps)
      const id = ctx.newId()
      const now = ctx.now().toISOString()
      const row: ApprovalRuleRow = {
        id,
        name: input.name,
        document_type: input.documentType,
        priority: input.priority,
        min_amount: input.minAmount ?? null,
        max_amount: input.maxAmount ?? null,
        currency: input.currency ?? null,
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.rules.insert(row)
      await writeSteps(deps, id, input.steps)
      ctx.audit.resource('approval-rule', id)
      return toRuleDto(deps, row)
    },
  }

  const updateRule: CommandHandlerRegistration<ApprovalRuleInput & { id: string; version: number }, ApprovalRuleDto> = {
    command: UpdateApprovalRule,
    access: RULE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { ...readRuleInput(input), id, version }
    },
    async handle(input, ctx) {
      const before = await deps.rules.findOne({ id: input.id })
      if (!before) throw ruleNotFound(input.id)
      await checkApprovers(deps, ctx.companyId!, input.steps)
      const patch = {
        name: input.name,
        document_type: input.documentType,
        priority: input.priority,
        min_amount: input.minAmount ?? null,
        max_amount: input.maxAmount ?? null,
        currency: input.currency ?? null,
        is_active: input.isActive === false ? 0 : 1,
        updated_at: ctx.now().toISOString(),
      }
      // Açık talepler kendi adımlarını dondurmuştur; kural değişikliği yalnızca yeni taleplere uygulanır.
      await deps.rules.updateVersioned({ id: input.id }, input.version, patch)
      await writeSteps(deps, input.id, input.steps)
      const changes: Record<string, { before: unknown; after: unknown }> = {}
      for (const [key, value] of Object.entries(patch)) {
        const old = before[key as keyof ApprovalRuleRow]
        if (key !== 'updated_at' && old !== value) changes[key] = { before: old, after: value }
      }
      ctx.audit.resource('approval-rule', input.id, changes)
      return toRuleDto(deps, (await deps.rules.findOne({ id: input.id }))!)
    },
  }

  const request: CommandHandlerRegistration<RequestApprovalInput, RequestApprovalResult> = {
    command: RequestApproval,
    access: APPROVAL_READ,
    validate(input) {
      const r = new InputReader(input)
      const documentType = r.text('documentType', { required: true, max: 80, pattern: DOCUMENT_TYPE }) ?? ''
      const documentId = r.text('documentId', { required: true, max: 64 }) ?? ''
      const documentNo = r.text('documentNo', { required: true, max: 64 }) ?? ''
      const title = r.text('title', { required: true, max: 200 }) ?? ''
      const amountRaw = r.text('amount', { max: 20 }) || null
      if (amountRaw && !isDecimal(amountRaw))
        r.issues.push({ path: 'amount', message: __('en çok 4 ondalıklı tutar olmalı') })
      const currency = r.text('currency', { max: 3, pattern: CURRENCY }) || null
      if (amountRaw && !currency) r.issues.push({ path: 'currency', message: __('tutar verildiyse zorunlu') })
      const requestedBy = r.text('requestedBy', { pattern: ID })
      const link =
        r.text('link', { max: 300, pattern: /^\/[^\s]*$/, patternMessage: __('uygulama içi yol olmalı') }) || null
      r.done()
      return {
        documentType,
        documentId,
        documentNo,
        title,
        amount: amountRaw,
        currency,
        link,
        ...(requestedBy ? { requestedBy } : {}),
      }
    },
    async handle(input, ctx) {
      const requester = ctx.principal?.kind === 'system' && input.requestedBy ? input.requestedBy : userId(ctx)
      const companyId = ctx.companyId!
      const open = await deps.requests.findOne({
        document_type: input.documentType,
        document_id: input.documentId,
        status: 'pending',
      })
      if (open) throw new ConflictError(__('Belge zaten onay bekliyor ({no}).', { no: open.no }), { details: { requestId: open.id } })
      const rules = await deps.rules.find({ document_type: input.documentType, is_active: 1 })
      const rule = selectRule(
        rules.map((r) => ({
          id: r.id,
          priority: r.priority,
          documentType: r.document_type,
          minAmount: r.min_amount,
          maxAmount: r.max_amount,
          currency: r.currency,
          isActive: r.is_active === 1,
          row: r,
        })),
        { documentType: input.documentType, amount: input.amount ?? null, currency: input.currency ?? null }
      )
      if (!rule) return { required: false }
      const ruleSteps = await deps.ruleSteps.find({ rule_id: rule.id }, { orderBy: [['step', 'asc']] })
      if (ruleSteps.length === 0) throw new DomainError(__('"{name}" kuralının adımı yok.', { name: rule.row.name }))
      const resolved: Array<{ step: ApprovalRuleStepRow; users: string[] }> = []
      for (const step of ruleSteps) {
        const users = await resolveApprovers(
          deps,
          companyId,
          step.approver_type as ApproverType,
          step.approver_id,
          requester
        )
        if (users.length === 0) {
          throw new DomainError(
            __('"{name}" kuralının {step}. adımında belgeyi onaylayabilecek kullanıcı yok (kendi belgenizi onaylayamazsınız).', { name: rule.row.name, step: step.step })
          )
        }
        resolved.push({ step, users })
      }
      const id = ctx.newId()
      const now = ctx.now().toISOString()
      const row: ApprovalRequestRow = {
        id,
        no: await ctx.sequences.next(APPROVAL_SEQUENCE.code),
        document_type: input.documentType,
        document_id: input.documentId,
        document_no: input.documentNo,
        title: input.title,
        amount: input.amount ?? null,
        currency: input.currency ?? null,
        link: input.link ?? null,
        rule_id: rule.id,
        rule_name: rule.row.name,
        step: 1,
        step_count: ruleSteps.length,
        status: 'pending',
        requested_by: requester,
        requested_at: now,
        decided_at: null,
        version: 1,
      }
      await deps.requests.insert(row)
      for (const { step, users } of resolved) {
        for (const user of users) {
          await deps.approvers.insert({
            request_id: id,
            step: step.step,
            approver_type: step.approver_type,
            approver_ref: step.approver_id,
            user_id: user,
          })
        }
      }
      const first = resolved[0]!.users
      ctx.publish(ApprovalRequestedV1, { ...eventBase(row, companyId), step: 1, approverIds: first })
      await notifyStep(deps, ctx, row, first)
      ctx.audit.resource('approval-request', id, { status: { before: null, after: 'pending' } })
      return { required: true, requestId: id, no: row.no }
    },
  }

  const idInput = (input: unknown, commentRequired = false) => {
    const r = new InputReader(input)
    const id = r.text('id', { required: true, pattern: ID }) ?? ''
    const comment = r.text('comment', { required: commentRequired, max: 1000 }) ?? ''
    r.done()
    return { id, comment }
  }

  const approve: CommandHandlerRegistration<{ id: string; comment?: string }, ApprovalRequestDto> = {
    command: ApproveRequest,
    access: APPROVAL_READ,
    validate: (input) => idInput(input),
    async handle(input, ctx) {
      const me = userId(ctx)
      const companyId = ctx.companyId!
      const row = await lockPending(deps, input.id)
      const current = await stepState(deps, row, row.step)
      const actor = await actorFor(deps, ctx, row, me, current)
      const denial = denialFor(row, me, actor.as, current)
      if (denial) throw new DomainError(ACT_DENIAL_MESSAGES[denial], { details: { reason: denial } })
      const now = ctx.now().toISOString()
      await deps.actions.insert({
        id: ctx.newId(),
        request_id: row.id,
        step: row.step,
        user_id: me,
        on_behalf_of: actor.onBehalfOf,
        action: 'approve',
        comment: input.comment ?? '',
        created_at: now,
      })
      const done = stepComplete({ ...current, approvedBy: [...current.approvedBy, actor.as] })
      if (done && row.step < row.step_count) {
        const next = row.step + 1
        await deps.requests.updateVersioned({ id: row.id }, row.version, { step: next })
        const nextApprovers = (await deps.approvers.find({ request_id: row.id, step: next })).map((a) => a.user_id)
        const updated = { ...row, step: next }
        ctx.publish(ApprovalRequestedV1, { ...eventBase(row, companyId), step: next, approverIds: nextApprovers })
        await notifyStep(deps, ctx, updated, nextApprovers)
        ctx.audit.resource('approval-request', row.id, { step: { before: row.step, after: next } })
      } else if (done) {
        await deps.requests.updateVersioned({ id: row.id }, row.version, { status: 'approved', decided_at: now })
        ctx.publish(ApprovalGrantedV1, { ...eventBase(row, companyId), approvedBy: me })
        await ctx.notifications.notify([row.requested_by], {
          kind: 'base.approval-granted',
          title: sourceText('Onaylandı: {title}', { title: row.title }),
          body: row.document_no,
          link: row.link ?? `/base/approvals/${row.id}`,
          resource: { type: 'approval-request', id: row.id },
        })
        ctx.audit.resource('approval-request', row.id, { status: { before: 'pending', after: 'approved' } })
      } else {
        ctx.audit.resource('approval-request', row.id)
      }
      return loadDto(deps, row.id)
    },
  }

  const reject: CommandHandlerRegistration<{ id: string; comment: string }, ApprovalRequestDto> = {
    command: RejectRequest,
    access: APPROVAL_READ,
    validate: (input) => idInput(input, true),
    async handle(input, ctx) {
      const me = userId(ctx)
      const row = await lockPending(deps, input.id)
      const current = await stepState(deps, row, row.step)
      const actor = await actorFor(deps, ctx, row, me, current)
      const denial = denialFor(row, me, actor.as, current)
      if (denial) throw new DomainError(ACT_DENIAL_MESSAGES[denial], { details: { reason: denial } })
      const now = ctx.now().toISOString()
      await deps.actions.insert({
        id: ctx.newId(),
        request_id: row.id,
        step: row.step,
        user_id: me,
        on_behalf_of: actor.onBehalfOf,
        action: 'reject',
        comment: input.comment,
        created_at: now,
      })
      await deps.requests.updateVersioned({ id: row.id }, row.version, { status: 'rejected', decided_at: now })
      ctx.publish(ApprovalRejectedV1, {
        ...eventBase(row, ctx.companyId!),
        rejectedBy: me,
        reason: input.comment,
      })
      await ctx.notifications.notify([row.requested_by], {
        kind: 'base.approval-rejected',
        title: sourceText('Reddedildi: {title}', { title: row.title }),
        body: input.comment,
        link: row.link ?? `/base/approvals/${row.id}`,
        resource: { type: 'approval-request', id: row.id },
      })
      ctx.audit.resource('approval-request', row.id, { status: { before: 'pending', after: 'rejected' } })
      return loadDto(deps, row.id)
    },
  }

  const cancel: CommandHandlerRegistration<{ requestId: string; documentId: string; comment?: string }, void> = {
    command: CancelApproval,
    access: APPROVAL_READ,
    validate(input) {
      const r = new InputReader(input)
      const requestId = r.text('requestId', { required: true, pattern: ID }) ?? ''
      const documentId = r.text('documentId', { required: true, max: 64 }) ?? ''
      const comment = r.text('comment', { max: 500 })
      r.done()
      return { requestId, documentId, ...(comment ? { comment } : {}) }
    },
    async handle(input, ctx) {
      const row = await lockPending(deps, input.requestId)
      if (row.status !== 'pending') return
      if (row.document_id !== input.documentId) throw new DomainError(__('Onay talebi bu belgeye ait değil.'))
      const me = userId(ctx)
      const now = ctx.now().toISOString()
      await deps.actions.insert({
        id: ctx.newId(),
        request_id: row.id,
        step: row.step,
        user_id: me,
        on_behalf_of: null,
        action: 'withdraw',
        comment: input.comment ?? 'Belge iptal edildi.',
        created_at: now,
      })
      await deps.requests.updateVersioned({ id: row.id }, row.version, { status: 'withdrawn', decided_at: now })
      ctx.publish(ApprovalWithdrawnV1, {
        ...eventBase(row, ctx.companyId!),
        withdrawnBy: me,
        comment: input.comment ?? 'Belge iptal edildi.',
      })
      ctx.audit.resource('approval-request', row.id, { status: { before: 'pending', after: 'withdrawn' } })
    },
  }

  const withdraw: CommandHandlerRegistration<{ id: string; comment?: string }, ApprovalRequestDto> = {
    command: WithdrawApproval,
    access: APPROVAL_READ,
    validate: (input) => idInput(input),
    async handle(input, ctx) {
      const me = userId(ctx)
      const row = await lockPending(deps, input.id)
      if (row.status !== 'pending') throw new DomainError(ACT_DENIAL_MESSAGES['not-pending'])
      if (row.requested_by !== me) throw new AuthorizationError(__('Talebi yalnızca talep sahibi geri çekebilir.'))
      const now = ctx.now().toISOString()
      await deps.actions.insert({
        id: ctx.newId(),
        request_id: row.id,
        step: row.step,
        user_id: me,
        on_behalf_of: null,
        action: 'withdraw',
        comment: input.comment ?? '',
        created_at: now,
      })
      await deps.requests.updateVersioned({ id: row.id }, row.version, { status: 'withdrawn', decided_at: now })
      ctx.publish(ApprovalWithdrawnV1, {
        ...eventBase(row, ctx.companyId!),
        withdrawnBy: me,
        comment: input.comment ?? '',
      })
      ctx.audit.resource('approval-request', row.id, { status: { before: 'pending', after: 'withdrawn' } })
      return loadDto(deps, row.id)
    },
  }

  return [createRule, updateRule, request, approve, reject, withdraw, cancel]
}
