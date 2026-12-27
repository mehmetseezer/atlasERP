/**
 * TCKN, IBAN ve sağlık bilgisi (kural 7): kolonda şifreli durur, herkese maskeli görünür, açık hâli ayrı izin
 * ister ve her görüntüleme denetim kaydına yazılır.
 */
import { AuthorizationError, ConflictError, isValidIban, isValidTckn, normalizeIban, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  GetEmployeeIdentity,
  RecordIdentityView,
  RevealEmployeeIdentity,
  UpdateEmployeeIdentity,
  type EmployeeIdentityDto,
  type EmployeeIdentityMaskedDto,
} from '../contracts/index.ts'
import { visibleEmployee } from './people.ts'
import type { EmployeeIdentityRow, PeopleTables } from './rows.ts'

const READ = { permission: 'hr.employee.read' } as const
const SENSITIVE = { permission: 'hr.employee.sensitive' } as const
const RESOURCE = 'hr.employee'
const VIEW_MS = 60_000

const FIELDS = ['national_id', 'iban', 'disability_degree'] as const
type Secret = (typeof FIELDS)[number]
type Context = Pick<HandlerContext, 'principal' | 'can' | 'crypto'>

/** Yalnızca son `keep` hane kalır. */
export const mask = (value: string, keep: number): string => (value ? '*'.repeat(Math.max(0, value.length - keep)) + value.slice(-keep) : '')

export function identityHandlers(t: PeopleTables & { readonly employeeIdentities: ScopedTable<EmployeeIdentityRow> }) {
  const table = t.employeeIdentities
  const context = (column: Secret, employeeId: string) => `employee_identities.${column}:${employeeId}`
  async function assertVisible(ctx: Context, id: string) {
    const row = await t.employees.findOne({ id })
    if (!row || !(await visibleEmployee(ctx, t))(row)) throw new NotFoundError(__('Personel bulunamadı.'))
  }
  function open(ctx: Context, row: EmployeeIdentityRow | undefined): Record<Secret, string> {
    const plain = (column: Secret) => (row?.[column] ? ctx.crypto.decrypt(row[column], context(column, row.employee_id)) : '')
    return { national_id: plain('national_id'), iban: plain('iban'), disability_degree: plain('disability_degree') }
  }
  const onlyEmployee = (raw: unknown) => {
    const r = new InputReader(raw)
    const employeeId = r.text('employeeId', { required: true, pattern: ID }) ?? ''
    r.done()
    return { employeeId }
  }
  const grant = (ctx: Context, employeeId: string) => `identity-view:${ctx.principal?.userId ?? 'sistem'}:${employeeId}`

  const masked: QueryHandlerRegistration<{ employeeId: string }, EmployeeIdentityMaskedDto> = {
    query: GetEmployeeIdentity,
    access: READ,
    validate: onlyEmployee,
    async handle({ employeeId }, ctx) {
      await assertVisible(ctx, employeeId)
      const v = open(ctx, await table.findOne({ employee_id: employeeId }))
      return { nationalId: mask(v.national_id, 2), iban: mask(v.iban, 4) }
    },
  }
  const view: CommandHandlerRegistration<{ employeeId: string }, void> = {
    command: RecordIdentityView,
    access: SENSITIVE,
    validate: onlyEmployee,
    async handle({ employeeId }, ctx) {
      await assertVisible(ctx, employeeId)
      ctx.audit.resource(RESOURCE, employeeId)
      ctx.afterCommit(() => ctx.cache.set(grant(ctx, employeeId), true, VIEW_MS))
    },
  }
  const reveal: QueryHandlerRegistration<{ employeeId: string }, EmployeeIdentityDto> = {
    query: RevealEmployeeIdentity,
    access: SENSITIVE,
    validate: onlyEmployee,
    async handle({ employeeId }, ctx) {
      await assertVisible(ctx, employeeId)
      if (!ctx.cache.get(grant(ctx, employeeId))) throw new AuthorizationError(__('Kimlik bilgisi, görüntüleme denetim kaydına yazıldıktan sonra okunur.'))
      const row = await table.findOne({ employee_id: employeeId })
      const v = open(ctx, row)
      return { nationalId: v.national_id, iban: v.iban, disabilityDegree: v.disability_degree, version: row?.version ?? 0 }
    },
  }
  type Update = { employeeId: string; version: number; nationalId?: string; iban?: string; disabilityDegree?: string }
  const update: CommandHandlerRegistration<Update, void> = {
    command: UpdateEmployeeIdentity,
    access: SENSITIVE,
    validate(raw) {
      const r = new InputReader(raw)
      const employeeId = r.text('employeeId', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 0 }) ?? 0
      const nationalId = r.text('nationalId', { max: 11 }) ?? ''
      const iban = normalizeIban(r.text('iban', { max: 42 }) ?? '')
      const disabilityDegree = r.text('disabilityDegree', { pattern: /^[123]?$/, patternMessage: __('listeden bir değer seçin') }) ?? ''
      if (nationalId && !isValidTckn(nationalId)) r.issues.push({ path: 'nationalId', message: __('geçerli bir TCKN ya da yabancı kimlik numarası değil') })
      if (iban && !isValidIban(iban)) r.issues.push({ path: 'iban', message: __('geçerli bir IBAN değil') })
      r.done()
      return { employeeId, version, nationalId, iban, disabilityDegree }
    },
    async handle(input, ctx) {
      await assertVisible(ctx, input.employeeId)
      const before = await table.lockForUpdate({ employee_id: input.employeeId })
      if ((before?.version ?? 0) !== input.version) throw new ConflictError(__('Kimlik bilgileri siz düzenlerken değişti; sayfayı yenileyin.'))
      const index = input.nationalId ? ctx.crypto.blindIndex(input.nationalId, 'employee_identities.national_id') : null
      const clash = index ? await table.findOne({ national_id_index: index }) : undefined
      if (clash && clash.employee_id !== input.employeeId) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'nationalId', message: __('bu TCKN başka bir personelde kayıtlı') }])
      const given: Record<Secret, string> = { national_id: input.nationalId ?? '', iban: input.iban ?? '', disability_degree: input.disabilityDegree ?? '' }
      const old = open(ctx, before)
      const seal = (column: Secret) => (given[column] ? ctx.crypto.encrypt(given[column], context(column, input.employeeId)) : '')
      const values = { national_id: seal('national_id'), national_id_index: index, iban: seal('iban'), disability_degree: seal('disability_degree'), updated_at: ctx.now().toISOString() }
      if (before) await table.updateVersioned({ id: before.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, employee_id: input.employeeId, ...values, version: 1 })
      // Denetim kaydına yalnızca hangi alanın değiştiği yazılır.
      const names: Record<Secret, string> = { national_id: 'nationalId', iban: 'iban', disability_degree: 'disabilityDegree' }
      ctx.audit.resource(RESOURCE, input.employeeId, Object.fromEntries(FIELDS.filter((c) => old[c] !== given[c]).map((c) => [names[c], { before: '[gizli]', after: '[gizli]' }])))
    },
  }
  return { commands: [view, update], queries: [masked, reveal] }
}
