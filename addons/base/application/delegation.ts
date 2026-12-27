/**
 * Vekâlet (Modül Kitapçığı base, iş kuralı 9; kabul kriteri 5): kullanıcı belirli tarih aralığında,
 * isterse belirli belge türleri için onay yetkisini bir vekile devreder. Vekil talepleri görür ve
 * asıl kullanıcı adına işlem yapar; işlem geçmişte "vekâleten" görünür. Asıl kullanıcı da görmeye
 * ve işlem yapmaya devam eder; ilk işlem geçerlidir.
 */
import { AuthorizationError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  CreateDelegation,
  ListDelegations,
  RevokeDelegation,
  type CreateDelegationInput,
  type DelegationDto,
} from '../contracts/index.ts'
import { DOCUMENT_TYPE, delegationCovers } from '../domain/approval.ts'
import type { UserCompanyRow, UserRow } from './ports/identity-store.ts'
import { ID, InputReader } from './validate.ts'

export type DelegationRow = {
  id: string
  company_id: string
  user_id: string
  delegate_id: string
  valid_from: string
  valid_to: string
  /** Virgülle ayrılmış belge türleri; boş: hepsi */
  document_types: string
  reason: string
  created_by: string
  created_at: string
}

export interface DelegationDeps {
  readonly delegations: ScopedTable<DelegationRow>
  readonly users: ScopedTable<UserRow>
  readonly userCompanies: ScopedTable<UserCompanyRow>
  readonly permissionsOf: (userId: string, companyId: string) => Promise<readonly string[]>
}

const MANAGE = 'base.delegation.manage'
const READ = { permission: 'base.approval.read' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/
/** En uzun vekâlet süresi (gün): unutulmuş sonsuz vekâletlere karşı. */
const MAX_DAYS = 366

const types = (row: Pick<DelegationRow, 'document_types'>) =>
  row.document_types ? row.document_types.split(',').filter(Boolean) : []

const window = (row: DelegationRow) => ({
  validFrom: row.valid_from,
  validTo: row.valid_to,
  documentTypes: types(row),
})

export const today = (ctx: Pick<HandlerContext, 'now'>) => localDate(ctx.now())

/** Bu vekile bugün, bu belge türü için yetki devretmiş kullanıcılar. */
export async function delegatorsOf(
  table: ScopedTable<DelegationRow>,
  delegateId: string,
  documentType: string | null,
  day: string
): Promise<Set<string>> {
  const rows = await table.find({ delegate_id: delegateId })
  return new Set(rows.filter((r) => delegationCovers(window(r), documentType, day)).map((r) => r.user_id))
}

/** Bu kullanıcıların bugün geçerli vekilleri (bildirimler için). */
export async function delegatesOf(
  table: ScopedTable<DelegationRow>,
  userIds: readonly string[],
  documentType: string,
  day: string
): Promise<string[]> {
  const wanted = new Set(userIds)
  const rows = await table.find()
  return [
    ...new Set(
      rows
        .filter((r) => wanted.has(r.user_id) && delegationCovers(window(r), documentType, day))
        .map((r) => r.delegate_id)
    ),
  ].filter((id) => !wanted.has(id))
}

async function canManage(deps: DelegationDeps, ctx: Pick<HandlerContext, 'principal' | 'companyId'>) {
  if (ctx.principal?.kind === 'system') return true
  const id = ctx.principal?.userId
  if (!id || !ctx.companyId) return false
  const granted = await deps.permissionsOf(id, ctx.companyId)
  return granted.includes(MANAGE) || granted.includes('*')
}

function me(ctx: Pick<HandlerContext, 'principal'>): string {
  const id = ctx.principal?.userId
  if (!id) throw new AuthorizationError(__('Vekâlet işlemleri yalnızca kullanıcı oturumuyla yapılabilir.'))
  return id
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export function delegationHandlers(deps: DelegationDeps) {
  const names = async () => new Map((await deps.users.find()).map((u) => [u.id, u.name]))
  const toDto = (row: DelegationRow, n: Map<string, string>, day: string): DelegationDto => ({
    id: row.id,
    userId: row.user_id,
    userName: n.get(row.user_id) ?? row.user_id,
    delegateId: row.delegate_id,
    delegateName: n.get(row.delegate_id) ?? row.delegate_id,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    documentTypes: types(row),
    reason: row.reason,
    active: delegationCovers(window(row), null, day),
    createdAt: row.created_at,
  })

  const list: QueryHandlerRegistration<{ scope?: 'mine' | 'all' }, DelegationDto[]> = {
    query: ListDelegations,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const scope = r.text('scope') || 'mine'
      if (scope !== 'mine' && scope !== 'all') r.issues.push({ path: 'scope', message: __('geçersiz') })
      r.done()
      return { scope: scope as 'mine' | 'all' }
    },
    async handle(input, ctx) {
      const all = input.scope === 'all'
      if (all && !(await canManage(deps, ctx))) throw new AuthorizationError(__('Bütün vekâletleri görme izniniz yok.'))
      const user = all ? '' : me(ctx)
      const rows = (await deps.delegations.find({}, { orderBy: [['valid_from', 'desc']] })).filter(
        (r) => all || r.user_id === user || r.delegate_id === user
      )
      const n = await names()
      const day = today(ctx)
      return rows.map((r) => toDto(r, n, day))
    },
  }

  const create: CommandHandlerRegistration<CreateDelegationInput, DelegationDto> = {
    command: CreateDelegation,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const userId = r.text('userId', { pattern: ID }) || undefined
      const delegateId = r.text('delegateId', { required: true, pattern: ID }) ?? ''
      const validFrom = r.text('validFrom', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const validTo = r.text('validTo', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const documentTypes = r.list('documentTypes', { pattern: DOCUMENT_TYPE })
      const reason = r.text('reason', { max: 500 }) ?? ''
      if (validFrom && validTo && validTo < validFrom)
        r.issues.push({ path: 'validTo', message: __('başlangıçtan önce olamaz') })
      else if (validFrom && validTo && daysBetween(validFrom, validTo) > MAX_DAYS)
        r.issues.push({ path: 'validTo', message: __('en çok {MAX_DAYS} gün', { MAX_DAYS }) })
      r.done()
      return {
        ...(userId ? { userId } : {}),
        delegateId,
        validFrom,
        validTo,
        documentTypes: [...new Set(documentTypes)],
        reason,
      }
    },
    async handle(input, ctx) {
      const actor = me(ctx)
      const companyId = ctx.companyId!
      const userId = input.userId ?? actor
      if (userId !== actor && !(await canManage(deps, ctx)))
        throw new AuthorizationError(__('Başka kullanıcı adına vekâlet tanımlama izniniz yok.'))
      if (input.delegateId === userId)
        throw new ValidationError(__('Kullanıcı kendisine vekâlet veremez.'), [
          { path: 'delegateId', message: __('aynı kişi') },
        ])
      const issues: Array<{ path: string; message: string }> = []
      for (const [path, id] of [
        ['userId', userId],
        ['delegateId', input.delegateId],
      ] as const) {
        const member = await deps.userCompanies.findOne({ user_id: id, company_id: companyId })
        const user = member ? await deps.users.findOne({ id }) : undefined
        if (!user || user.is_active !== 1) issues.push({ path, message: __('şirkette etkin böyle bir kullanıcı yok') })
      }
      if (input.validTo < today(ctx)) issues.push({ path: 'validTo', message: __('geçmiş bir tarih olamaz') })
      if (issues.length) throw new ValidationError(__('Lütfen işaretli alanları düzeltin.'), issues)
      const row: DelegationRow = {
        id: ctx.newId(),
        company_id: companyId,
        user_id: userId,
        delegate_id: input.delegateId,
        valid_from: input.validFrom,
        valid_to: input.validTo,
        document_types: (input.documentTypes ?? []).join(','),
        reason: input.reason ?? '',
        created_by: actor,
        created_at: ctx.now().toISOString(),
      }
      await deps.delegations.insert(row)
      ctx.audit.resource('delegation', row.id, {
        user_id: { before: null, after: row.user_id },
        delegate_id: { before: null, after: row.delegate_id },
        valid_to: { before: null, after: row.valid_to },
      })
      await ctx.notifications.notify([row.delegate_id], {
        kind: 'base.delegation-granted',
        title: sourceText('Size vekâlet verildi'),
        body: `${row.valid_from} – ${row.valid_to}`,
        link: '/base/delegations',
        resource: { type: 'delegation', id: row.id },
      })
      return toDto(row, await names(), today(ctx))
    },
  }

  const revoke: CommandHandlerRegistration<{ id: string }, void> = {
    command: RevokeDelegation,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const actor = me(ctx)
      const row = await deps.delegations.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Vekâlet bulunamadı.'), { details: { id: input.id } })
      const own = row.user_id === actor || row.delegate_id === actor
      if (!own && !(await canManage(deps, ctx)))
        throw new NotFoundError(__('Vekâlet bulunamadı.'), { details: { id: input.id } })
      await deps.delegations.delete({ id: row.id })
      ctx.audit.resource('delegation', row.id, { delegate_id: { before: row.delegate_id, after: null } })
    },
  }

  return { queries: [list] as const, commands: [create, revoke] as const }
}
