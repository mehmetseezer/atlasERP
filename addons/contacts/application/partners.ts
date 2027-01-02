/**
 * Cari kartı, adres, iletişim kişisi, banka hesabı ve cari grubu işleyicileri
 * (Modül Kitapçığı contacts, "İş kuralları" 1–4 ve 8).
 */
import { AuthorizationError, ConflictError, NotFoundError, ValidationError, normalizeIban, __, sourceText, translated } from '@atlas/kernel'
import {
  EMAIL,
  foldTr,
  ID,
  InputReader,
  matchesAny,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreatePartner,
  CreatePartnerGroup,
  DeletePartner,
  PartnerDeleteCheck,
  FindContactByEmail,
  FindPartners,
  GetPartnerGroup,
  GetPartner,
  GetPartnerAddresses,
  GetPartnerLookups,
  GetPartnerTaxProfile,
  ListPartnerGroups,
  ListPartners,
  PartnerCreatedV1,
  PartnerUpdatedV1,
  RemovePartnerAddress,
  RemovePartnerBankAccount,
  RemovePartnerPerson,
  SavePartnerAddress,
  SavePartnerBankAccount,
  SavePartnerPerson,
  UpdatePartner,
  UpdatePartnerGroup,
  GetPartnerCustomFields,
  PagePartners,
  ListPartnerNames,
  ListPartnerBankAccounts,
  type ContactMatchDto,
  type AddressDto,
  type AddressInput,
  type AddressTypeDto,
  type BankAccountDto,
  type BankAccountInput,
  type PartnerDetailDto,
  type PartnerDto,
  type PartnerGroupDto,
  type PartnerGroupInput,
  type PartnerLookupsDto,
  type LookupSet,
  type PartnerInput,
  type PartnerRoleDto,
  type PartnerSummaryDto,
  type PartnerTaxProfileDto,
  type PersonDto,
  type PersonInput,
  type PersonRoleDto,
  type PartnerNameDto,
} from '../contracts/index.ts'
import {
  ADDRESS_TYPES,
  PARTNER_CODE,
  PARTNER_KINDS,
  PARTNER_ROLES,
  PERSON_ROLES,
  ibanIssue,
  isProspectOnly,
  missingInfo,
  taxIdentityIssues,
  type PartnerKind,
  duplicatesOf,
} from '../domain/partner.ts'
import { loadSettings, type ContactsSettings } from './settings.ts'
import type { ReferenceData } from './ports/reference-data.ts'
import type { AddressRow, BankAccountRow, ContactsTables, GroupRow, PartnerRow, PersonRow } from './rows.ts'

export const PARTNER_SEQUENCE = translated({
  code: 'contacts.partner',
  pattern: 'CR-{SEQ:6}',
  reset: 'never',
  label: 'Cari kodu',
} as const)

const READ = { permission: 'contacts.partner.read' } as const
const CREATE = { permission: 'contacts.partner.create' } as const
const UPDATE = { permission: 'contacts.partner.update' } as const
const SETTINGS = { permission: 'contacts.settings.manage' } as const

const COUNTRY = /^[A-Z]{2}$/
const CURRENCY = /^[A-Z]{3}$/
const DIGITS = /^\d+$/

export interface ContactsDeps {
  readonly t: ContactsTables
  readonly refs: ReferenceData
}

// --- Eşleme ------------------------------------------------------------------------------

const ROLE_COLUMN = { customer: 'is_customer', supplier: 'is_supplier', prospect: 'is_prospect' } as const
export const rolesOf = (r: PartnerRow): PartnerRoleDto[] => [
  ...(r.is_customer ? (['customer'] as const) : []),
  ...(r.is_supplier ? (['supplier'] as const) : []),
  ...(r.is_prospect ? (['prospect'] as const) : []),
]

export function toPartner(r: PartnerRow): PartnerDto {
  return {
    id: r.id,
    code: r.code,
    kind: r.kind as PartnerKind,
    name: r.name,
    shortName: r.short_name,
    taxNumber: r.tax_number,
    nationalId: r.national_id,
    taxOfficeId: r.tax_office_id,
    foreignTaxId: r.foreign_tax_id,
    countryCode: r.country_code,
    roles: rolesOf(r),
    groupId: r.group_id,
    salesRepUserId: r.sales_rep_user_id,
    currencyCode: r.currency_code,
    paymentTermCustomerId: r.payment_term_customer_id,
    paymentTermSupplierId: r.payment_term_supplier_id,
    incoterm: r.incoterm,
    riskStatus: r.risk_status as PartnerDto['riskStatus'],
    riskReason: r.blocked_reason,
    creditLimit: r.credit_limit,
    creditLimitCurrency: r.credit_limit_currency,
    email: r.email,
    phone: r.phone,
    website: r.website,
    mersisNo: r.mersis_no,
    notes: r.notes,
    isDesignatedBuyer: r.is_designated_buyer === 1,
    isActive: r.is_active === 1,
    mergedIntoId: r.merged_into_id ?? null,
    anonymizedAt: r.anonymized_at ?? null,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

export function toSummary(r: PartnerRow, cityCode: string): PartnerSummaryDto {
  return {
    id: r.id,
    code: r.code,
    kind: r.kind as PartnerKind,
    name: r.name,
    roles: rolesOf(r),
    taxId: r.tax_number || r.national_id || r.foreign_tax_id,
    countryCode: r.country_code,
    cityCode,
    phone: r.phone,
    email: r.email,
    groupId: r.group_id,
    salesRepUserId: r.sales_rep_user_id,
    riskStatus: r.risk_status as PartnerSummaryDto['riskStatus'],
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
  }
}

const toAddress = (r: AddressRow): AddressDto => ({
  id: r.id,
  partnerId: r.partner_id,
  type: r.type as AddressTypeDto,
  name: r.name,
  line1: r.line1,
  line2: r.line2,
  districtId: r.district_id,
  cityCode: r.city_code,
  postalCode: r.postal_code,
  countryCode: r.country_code,
  isDefault: r.is_default === 1,
  deliveryNotes: r.delivery_notes,
})

const toPerson = (r: PersonRow): PersonDto => ({
  id: r.id,
  partnerId: r.partner_id,
  name: r.name,
  title: r.title,
  department: r.department,
  email: r.email,
  phone: r.phone,
  mobile: r.mobile,
  isPrimary: r.is_primary === 1,
  roles: r.roles ? (r.roles.split(',') as PersonRoleDto[]) : [],
})

const toBankAccount = (r: BankAccountRow): BankAccountDto => ({
  id: r.id,
  partnerId: r.partner_id,
  bankId: r.bank_id,
  branchName: r.branch_name,
  iban: r.iban,
  accountNo: r.account_no,
  currencyCode: r.currency_code,
  isDefault: r.is_default === 1,
})

const ADDRESS_ORDER: Record<string, number> = { invoice: 0, head_office: 1, delivery: 2, branch: 3, other: 4 }
const sortAddresses = (rows: AddressRow[]) =>
  [...rows].sort(
    (a, b) =>
      (ADDRESS_ORDER[a.type] ?? 9) - (ADDRESS_ORDER[b.type] ?? 9) ||
      b.is_default - a.is_default ||
      a.created_at.localeCompare(b.created_at)
  )

// --- Girdi okuma -------------------------------------------------------------------------

const opt = <K extends string, V>(key: K, value: V | undefined | '') =>
  (value === undefined || value === '' ? {} : { [key]: value }) as Partial<Record<K, V>>

export function readPartner(r: InputReader): PartnerInput {
  const code = r.text('code', { max: 30 })?.toUpperCase()
  if (code && !PARTNER_CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, . - _ (en çok 30)') })
  const kind = r.text('kind', { required: true }) ?? ''
  if (kind && !PARTNER_KINDS.includes(kind as PartnerKind)) r.issues.push({ path: 'kind', message: __('geçersiz değer') })
  const roles = r.list('roles', { pattern: /^(customer|supplier|prospect)$/ }) as PartnerRoleDto[]
  if (roles.length === 0) r.issues.push({ path: 'roles', message: __('en az bir rol seçin') })
  const isActive = r.bool('isActive')
  const isDesignatedBuyer = r.bool('isDesignatedBuyer')
  const segmentIds = r.has('segmentIds') ? r.list('segmentIds', { pattern: ID, max: 50 }) : undefined
  return {
    ...opt('code', code),
    kind: kind as PartnerKind,
    name: r.text('name', { required: true, max: 250 }) ?? '',
    ...opt('shortName', r.text('shortName', { max: 60 })),
    countryCode: r.text('countryCode', { required: true, pattern: COUNTRY, patternMessage: __('ülke kodu (TR)') }) ?? '',
    ...opt('taxNumber', r.text('taxNumber', { max: 10, pattern: DIGITS, patternMessage: __('yalnızca rakam') })),
    ...opt('nationalId', r.text('nationalId', { max: 11, pattern: DIGITS, patternMessage: __('yalnızca rakam') })),
    ...opt('taxOfficeId', r.text('taxOfficeId', { pattern: ID })),
    ...opt('foreignTaxId', r.text('foreignTaxId', { max: 30 })),
    roles,
    ...opt('groupId', r.text('groupId', { pattern: ID })),
    ...(segmentIds ? { segmentIds } : {}),
    ...opt('salesRepUserId', r.text('salesRepUserId', { pattern: ID })),
    ...opt('currencyCode', r.text('currencyCode', { pattern: CURRENCY })),
    ...opt('paymentTermCustomerId', r.text('paymentTermCustomerId', { pattern: ID })),
    ...opt('paymentTermSupplierId', r.text('paymentTermSupplierId', { pattern: ID })),
    ...opt('incoterm', r.text('incoterm', { pattern: CURRENCY, patternMessage: __('Incoterms kodu (EXW)') })),
    ...opt('email', r.text('email', { max: 254, pattern: EMAIL, patternMessage: __('geçerli bir e-posta değil') })),
    ...opt('phone', r.text('phone', { max: 30 })),
    ...opt('website', r.text('website', { max: 200 })),
    ...opt('mersisNo', r.text('mersisNo', { max: 16, pattern: /^\d{16}$/, patternMessage: __('16 haneli olmalı') })),
    ...opt('notes', r.text('notes', { max: 2000 })),
    ...(isDesignatedBuyer ? { isDesignatedBuyer } : {}),
    ...(isActive === undefined ? {} : { isActive }),
  }
}

// --- Yardımcılar -------------------------------------------------------------------------

/** Özel alan hedefi (ADR-0010): cari kartındaki "Ek bilgiler". */
export const PARTNER_RESOURCE = 'contacts.partner'

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends PartnerInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

const partnerNotFound = () => new NotFoundError(__('Cari bulunamadı.'))

export const READ_ALL = 'contacts.partner.read-all'
type ScopeCtx = Pick<HandlerContext, 'principal' | 'can'>

/**
 * Kayıt kuralı "yalnızca kendi müşterileri": `contacts.partner.read-all` izni olmayan
 * kullanıcı yalnızca temsilcisi olduğu ve temsilcisi atanmamış carileri görür.
 */
async function partnerRule(ctx: ScopeCtx): Promise<Array<TableFilter<PartnerRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [{ sales_rep_user_id: null }, ...(me ? [{ sales_rep_user_id: me }] : [])]
}
export async function partnerScope(ctx: ScopeCtx): Promise<(row: PartnerRow) => boolean> {
  const rule = await partnerRule(ctx)
  return (row) => matchesAny<PartnerRow>(rule, row)
}

async function assertVisible(ctx: ScopeCtx, row: PartnerRow): Promise<PartnerRow> {
  if (!(await partnerScope(ctx))(row))
    throw new AuthorizationError(__('Bu cari başka bir satış temsilcisine ait; görme yetkiniz yok.'))
  return row
}

export async function loadPartner(deps: ContactsDeps, ctx: ScopeCtx, id: string): Promise<PartnerRow> {
  const row = await deps.t.partners.findOne({ id })
  if (!row) throw partnerNotFound()
  return assertVisible(ctx, row)
}

/** Anonimleştirilmiş kart salt okunurdur; birleştirilmiş kart yeniden etkinleştirilemez. */
export function assertWritable(row: PartnerRow, activate = false): void {
  if (row.anonymized_at) throw new ValidationError(__('Anonimleştirilmiş cari kartı değiştirilemez (KVKK).'), [])
  if (activate && row.merged_into_id)
    throw new ValidationError(__('Birleştirilmiş kart yeniden etkinleştirilemez; kalan kartı kullanın.'), [
      { path: 'isActive', message: __('birleştirildi') },
    ])
}

export async function lockPartner(deps: ContactsDeps, ctx: ScopeCtx, id: string): Promise<PartnerRow> {
  const row = await deps.t.partners.lockForUpdate({ id })
  if (!row) throw partnerNotFound()
  return assertVisible(ctx, row)
}

/** Kural 2 ve başvuru denetimleri; hatalar alan bazında toplanır. */
export async function checkPartner(deps: ContactsDeps, companyId: string, input: PartnerInput): Promise<void> {
  const issues = taxIdentityIssues({
    kind: input.kind,
    countryCode: input.countryCode,
    taxNumber: input.taxNumber ?? '',
    nationalId: input.nationalId ?? '',
    taxOfficeId: input.taxOfficeId ?? '',
    foreignTaxId: input.foreignTaxId ?? '',
    prospectOnly: isProspectOnly(input.roles),
  })
  const refs = deps.refs
  const missing = (path: string) => issues.push({ path, message: __('listede yok') })
  if (!(await refs.country(input.countryCode))) missing('countryCode')
  if (input.taxOfficeId && !(await refs.taxOffice(input.taxOfficeId))) missing('taxOfficeId')
  if (input.currencyCode && !(await refs.currency(input.currencyCode))) missing('currencyCode')
  if (input.paymentTermCustomerId && !(await refs.paymentTerm(input.paymentTermCustomerId)))
    missing('paymentTermCustomerId')
  if (input.paymentTermSupplierId && !(await refs.paymentTerm(input.paymentTermSupplierId)))
    missing('paymentTermSupplierId')
  if (input.incoterm && !(await refs.incoterm(input.incoterm))) missing('incoterm')
  if (input.groupId && !(await deps.t.groups.findOne({ id: input.groupId }))) missing('groupId')
  if (input.salesRepUserId && !(await refs.user(input.salesRepUserId))) missing('salesRepUserId')
  if (issues.length > 0) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Ayarlardaki zorunlu alanlar (telefon, e-posta). */
export function requiredContactIssues(
  settings: Pick<ContactsSettings, 'require_phone' | 'require_email'>,
  input: { phone?: string; email?: string }
): Array<{ path: string; message: string }> {
  return [
    ...(settings.require_phone === 1 && !input.phone ? [{ path: 'phone', message: __('cari ayarlarında zorunlu') }] : []),
    ...(settings.require_email === 1 && !input.email ? [{ path: 'email', message: __('cari ayarlarında zorunlu') }] : []),
  ]
}

async function assertRequiredContact(deps: ContactsDeps, input: PartnerInput): Promise<ContactsSettings> {
  const settings = await loadSettings(deps)
  const issues = requiredContactIssues(settings, input)
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return settings
}

/** Mükerrer şüphesi: ayarlardaki sorumluya bildirim gider (kayıt yine açılır). */
async function notifyDuplicates(deps: ContactsDeps, ctx: HandlerContext, row: PartnerRow, settings: ContactsSettings) {
  if (!settings.duplicate_owner_user_id || row.is_active !== 1) return
  const others = await deps.t.partners.find({ is_active: 1 })
  const hits = duplicatesOf(row, others, {
    name: settings.duplicate_by_name === 1,
    phone: settings.duplicate_by_phone === 1,
    email: settings.duplicate_by_email === 1,
  })
  if (hits.length === 0) return
  const byId = new Map(others.map((o) => [o.id, o]))
  const first = byId.get(hits[0]!.id)!
  await ctx.notifications.notify([settings.duplicate_owner_user_id], {
    kind: 'contacts.partner-duplicate-suspected',
    title: sourceText('Mükerrer şüphesi: {code} · {name}', { code: row.code, name: row.name }),
    body: `${hits[0]!.reason}: ${first.code} · ${first.name}${hits.length > 1 ? sourceText(' ve {count} eşleşme daha', { count: hits.length - 1 }) : ''}`,
    link: '/contacts/workspace#duplicates',
    resource: { type: 'contacts.partner', id: row.id },
  })
}

/** Kural 3: aynı VKN veya TCKN ile ikinci etkin cari açılamaz; hata mevcut kartı gösterir. */
export async function assertUniqueIdentity(
  deps: ContactsDeps,
  companyId: string,
  input: { taxNumber?: string; nationalId?: string; isActive?: boolean },
  selfId?: string
): Promise<void> {
  if (input.isActive === false) return
  const checks: Array<['tax_number' | 'national_id', string | undefined, string]> = [
    ['tax_number', input.taxNumber, 'VKN'],
    ['national_id', input.nationalId, 'TCKN'],
  ]
  for (const [column, value, label] of checks) {
    if (!value) continue
    const same = (await deps.t.partners.find({ [column]: value, is_active: 1 })).find((p) => p.id !== selfId)
    if (same)
      throw new ConflictError(__('Bu {label} ile açılmış etkin bir cari var: {code} · {name}.', { label, code: same.code, name: same.name }), {
        details: { partnerId: same.id, partnerCode: same.code },
      })
  }
}

export function partnerColumns(input: PartnerInput) {
  return {
    kind: input.kind,
    name: input.name,
    short_name: input.shortName ?? '',
    tax_number: input.taxNumber ?? '',
    national_id: input.nationalId ?? '',
    tax_office_id: input.taxOfficeId ?? null,
    foreign_tax_id: input.foreignTaxId ?? '',
    country_code: input.countryCode,
    is_customer: input.roles.includes('customer') ? 1 : 0,
    is_supplier: input.roles.includes('supplier') ? 1 : 0,
    is_prospect: input.roles.includes('prospect') ? 1 : 0,
    group_id: input.groupId ?? null,
    sales_rep_user_id: input.salesRepUserId ?? null,
    currency_code: input.currencyCode ?? null,
    payment_term_customer_id: input.paymentTermCustomerId ?? null,
    payment_term_supplier_id: input.paymentTermSupplierId ?? null,
    incoterm: input.incoterm ?? null,
    email: input.email ?? '',
    phone: input.phone ?? '',
    website: input.website ?? '',
    mersis_no: input.mersisNo ?? '',
    notes: input.notes ?? '',
    is_designated_buyer: input.isDesignatedBuyer ? 1 : 0,
  }
}

const FIELD_NAMES: Record<string, string> = {
  kind: 'kind',
  name: 'name',
  short_name: 'shortName',
  tax_number: 'taxNumber',
  national_id: 'nationalId',
  tax_office_id: 'taxOfficeId',
  foreign_tax_id: 'foreignTaxId',
  country_code: 'countryCode',
  is_customer: 'roles',
  is_supplier: 'roles',
  is_prospect: 'roles',
  group_id: 'groupId',
  sales_rep_user_id: 'salesRepUserId',
  currency_code: 'currencyCode',
  payment_term_customer_id: 'paymentTermCustomerId',
  payment_term_supplier_id: 'paymentTermSupplierId',
  incoterm: 'incoterm',
  email: 'email',
  phone: 'phone',
  website: 'website',
  mersis_no: 'mersisNo',
  notes: 'notes',
  is_active: 'isActive',
  is_designated_buyer: 'isDesignatedBuyer',
  code: 'code',
}

/** Carinin segmentlerini verilen listeye eşitler; değişiklik yoksa undefined. */
export async function setPartnerSegments(
  deps: ContactsDeps,
  ctx: HandlerContext,
  partnerId: string,
  ids: readonly string[]
): Promise<{ before: string; after: string } | undefined> {
  const [all, own] = await Promise.all([
    deps.t.segments.find({}, { orderBy: [['name', 'asc']] }),
    deps.t.partnerSegments.find({ partner_id: partnerId }),
  ])
  const want = new Set(ids)
  if ([...want].some((id) => !all.some((s) => s.id === id)))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'segmentIds', message: __('listede yok') }])
  const has = new Set(own.map((o) => o.segment_id))
  const text = (set: ReadonlySet<string>) => all.filter((s) => set.has(s.id)).map((s) => s.name).join(', ')
  const added = [...want].filter((id) => !has.has(id))
  const dropped = own.filter((o) => !want.has(o.segment_id))
  if (!added.length && !dropped.length) return undefined
  for (const o of dropped) await deps.t.partnerSegments.delete({ id: o.id })
  for (const segment_id of added)
    await deps.t.partnerSegments.insert({ id: ctx.newId(), company_id: ctx.companyId!, partner_id: partnerId, segment_id })
  return { before: text(has), after: text(want) }
}

export function changedFields(before: PartnerRow, patch: Record<string, unknown>) {
  const names = new Set<string>()
  const diff: Record<string, { before: unknown; after: unknown }> = {}
  for (const [k, v] of Object.entries(patch)) {
    const name = FIELD_NAMES[k]
    if (!name || before[k as keyof PartnerRow] === v) continue
    names.add(name)
    diff[k] = { before: before[k as keyof PartnerRow], after: v }
  }
  return { names: [...names], diff }
}

async function touchPartner(
  deps: ContactsDeps,
  ctx: HandlerContext,
  partner: PartnerRow,
  changed: string
): Promise<void> {
  await deps.t.partners.update(
    { id: partner.id },
    { updated_at: ctx.now().toISOString(), version: partner.version + 1 }
  )
  ctx.publish(PartnerUpdatedV1, { partnerId: partner.id, changed: [changed] }, { aggregateId: partner.id })
}

/** Aynı türde tek varsayılan kalır: yeni varsayılan seçilince diğerleri kaldırılır. */
async function clearDefaults<R extends { id: string; is_default: number }>(
  rows: R[],
  keep: string,
  unset: (id: string) => Promise<unknown>
): Promise<void> {
  for (const r of rows) if (r.id !== keep && r.is_default === 1) await unset(r.id)
}

// --- Sorgular ----------------------------------------------------------------------------

export function contactsQueryHandlers(deps: ContactsDeps) {
  const cityOf = async (partnerIds?: readonly string[]): Promise<Map<string, string>> => {
    const map = new Map<string, string>()
    for (const a of sortAddresses(await deps.t.addresses.select(partnerIds ? { where: { partner_id: { in: partnerIds } } } : {})))
      if (a.city_code && !map.has(a.partner_id)) map.set(a.partner_id, a.city_code)
    return map
  }

  const list: QueryHandlerRegistration<{ role?: PartnerRoleDto; includeInactive?: boolean }, PartnerSummaryDto[]> = {
    query: ListPartners,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const role = r.text('role')
      if (role && !PARTNER_ROLES.includes(role as PartnerRoleDto)) r.issues.push({ path: 'role', message: __('geçersiz') })
      const includeInactive = r.bool('includeInactive')
      r.done()
      return { ...opt('role', role as PartnerRoleDto), ...(includeInactive ? { includeInactive } : {}) }
    },
    async handle(input, ctx) {
      const visible = await partnerScope(ctx)
      const rows = (await deps.t.partners.find({})).filter(
        (p) =>
          visible(p) && (input.includeInactive || p.is_active === 1) && (!input.role || rolesOf(p).includes(input.role))
      )
      const cities = await cityOf()
      return rows.sort((a, b) => a.name.localeCompare(b.name, 'tr')).map((p) => toSummary(p, cities.get(p.id) ?? ''))
    },
  }

  const page: QueryHandlerRegistration<
    { role?: PartnerRoleDto; includeInactive?: boolean; segmentId?: string; groupId?: string; salesRepUserId?: string; grid: PageRequest },
    PageResult<PartnerSummaryDto>
  > = {
    query: PagePartners,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const role = r.text('role')
      if (role && !PARTNER_ROLES.includes(role as PartnerRoleDto)) r.issues.push({ path: 'role', message: __('geçersiz') })
      const includeInactive = r.bool('includeInactive')
      const only = {
        ...opt('segmentId', r.text('segmentId', { pattern: ID })),
        ...opt('groupId', r.text('groupId', { pattern: ID })),
        ...opt('salesRepUserId', r.text('salesRepUserId', { pattern: ID })),
      }
      const grid = readPageRequest(r)
      r.done()
      return { ...only, ...opt('role', role as PartnerRoleDto), ...(includeInactive ? { includeInactive } : {}), grid }
    },
    async handle({ role, includeInactive, segmentId, groupId, salesRepUserId, grid }, ctx) {
      const inSegment = segmentId ? (await deps.t.partnerSegments.find({ segment_id: segmentId })).map((s) => s.partner_id) : undefined
      const found = await tablePage(
        deps.t.partners,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(PARTNER_RESOURCE) } }] },
          where: { ...(includeInactive ? {} : { is_active: 1 }), ...(role ? { [ROLE_COLUMN[role]]: 1 } : {}),
            ...(inSegment ? { id: { in: inSegment } } : {}),
            ...(groupId ? { group_id: groupId } : {}),
            ...(salesRepUserId ? { sales_rep_user_id: salesRepUserId } : {}),
          },
          anyOf: [await partnerRule(ctx)],
          orderBy: [['name', 'asc', 'text']],
        },
        grid,
        {
          name: 'name',
          code: 'code',
          phone: 'phone',
          // TCKN şifrelidir; yalnızca tam numarayla bulunur.
          taxId: ({ term }) => [{ tax_number: { startsWith: term } }, { national_id: term }],
        }
      )
      const cities = await cityOf(found.rows.map((p) => p.id))
      return { ...found, rows: found.rows.map((p) => toSummary(p, cities.get(p.id) ?? '')) }
    },
  }

  const names: QueryHandlerRegistration<
    { roles?: readonly PartnerRoleDto[]; ids?: readonly string[]; name?: string; code?: string },
    PartnerNameDto[]
  > = {
    query: ListPartnerNames,
    access: READ,
    async handle({ roles, ids, name, code }, ctx) {
      const rows = await deps.t.partners.select({
        where: {
          ...(ids ? { id: { in: ids } } : {}),
          ...(name ? { name: { startsWith: name } } : {}),
          ...(code ? { code: { startsWith: code } } : {}),
          ...(ids || name || code ? {} : { is_active: 1 }),
        },
        anyOf: [await partnerRule(ctx), ...(roles ? [roles.map((r) => ({ [ROLE_COLUMN[r]]: 1 }))] : [])],
        orderBy: [['name', 'asc', 'text']],
      })
      return rows.map((p) => ({ id: p.id, code: p.code, name: p.name }))
    },
  }

  const bankAccounts: QueryHandlerRegistration<
    { ids?: readonly string[] },
    Array<Pick<BankAccountDto, 'partnerId' | 'iban' | 'currencyCode' | 'isDefault'>>
  > = {
    query: ListPartnerBankAccounts,
    access: READ,
    async handle({ ids }, ctx) {
      const [partners, rows] = await Promise.all([
        deps.t.partners.select({ where: { is_active: 1, ...(ids ? { id: { in: ids } } : {}) }, anyOf: [await partnerRule(ctx)] }),
        deps.t.bankAccounts.select(ids ? { where: { partner_id: { in: ids } } } : {}),
      ])
      const visible = new Set(partners.map((p) => p.id))
      return rows
        .filter((b) => visible.has(b.partner_id))
        .map((b) => ({ partnerId: b.partner_id, iban: b.iban, currencyCode: b.currency_code, isDefault: b.is_default === 1 }))
    },
  }

  const find: QueryHandlerRegistration<{ text: string; role?: PartnerRoleDto; limit?: number }, PartnerSummaryDto[]> = {
    query: FindPartners,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const text = r.text('text', { max: 100 }) ?? ''
      const role = r.text('role')
      if (role && !PARTNER_ROLES.includes(role as PartnerRoleDto)) r.issues.push({ path: 'role', message: __('geçersiz') })
      const limit = r.int('limit', { min: 1, max: 100 })
      r.done()
      return { text, ...opt('role', role as PartnerRoleDto), ...(limit ? { limit } : {}) }
    },
    async handle(input, ctx) {
      const needle = foldTr(input.text)
      const visible = await partnerScope(ctx)
      const rows = (await deps.t.partners.find({ is_active: 1 })).filter(
        (p) =>
          visible(p) &&
          (!input.role || rolesOf(p).includes(input.role)) &&
          (foldTr(p.code).startsWith(needle) ||
            foldTr(p.name).startsWith(needle) ||
            foldTr(p.short_name).startsWith(needle) ||
            (needle.length >= 3 && (p.tax_number.startsWith(needle) || p.national_id === needle)))
      )
      return rows
        .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
        .slice(0, input.limit ?? 20)
        .map((p) => toSummary(p, ''))
    },
  }

  const customFields: QueryHandlerRegistration<
    { id?: string },
    { definitions: CustomFieldDefinition[]; values: CustomFieldValues }
  > = {
    query: GetPartnerCustomFields,
    access: READ,
    async handle(input, ctx) {
      const definitions = await ctx.customFields.definitions(PARTNER_RESOURCE)
      if (!input?.id) return { definitions, values: {} }
      const row = await loadPartner(deps, ctx, String(input.id))
      return { definitions, values: await ctx.customFields.values(PARTNER_RESOURCE, row.id) }
    },
  }

  const get: QueryHandlerRegistration<{ id: string }, PartnerDetailDto> = {
    query: GetPartner,
    access: READ,
    async handle(input, ctx) {
      const row = await loadPartner(deps, ctx, String(input?.id ?? ''))
      const [addresses, people, banks, segments] = await Promise.all([
        deps.t.addresses.find({ partner_id: row.id }),
        deps.t.people.find({ partner_id: row.id }, { orderBy: [['created_at', 'asc']] }),
        deps.t.bankAccounts.find({ partner_id: row.id }, { orderBy: [['created_at', 'asc']] }),
        deps.t.partnerSegments.find({ partner_id: row.id }),
      ])
      const partner = toPartner(row)
      return {
        ...partner,
        segmentIds: segments.map((s) => s.segment_id),
        addresses: sortAddresses(addresses).map(toAddress),
        people: [...people].sort((a, b) => b.is_primary - a.is_primary).map(toPerson),
        bankAccounts: [...banks].sort((a, b) => b.is_default - a.is_default).map(toBankAccount),
        missingInfo: missingInfo({
          hasInvoiceAddress: addresses.some((a) => a.type === 'invoice'),
          email: row.email,
          phone: row.phone,
          roles: partner.roles,
          taxIdMissing:
            isProspectOnly(partner.roles) &&
            taxIdentityIssues({ ...partner, taxOfficeId: partner.taxOfficeId ?? '' }).length > 0,
        }),
      }
    },
  }

  const addresses: QueryHandlerRegistration<{ id: string; type?: AddressTypeDto }, AddressDto[]> = {
    query: GetPartnerAddresses,
    access: READ,
    async handle(input, ctx) {
      const row = await loadPartner(deps, ctx, String(input?.id ?? ''))
      const rows = await deps.t.addresses.find({ partner_id: row.id })
      return sortAddresses(rows)
        .filter((a) => !input.type || a.type === input.type)
        .map(toAddress)
    },
  }

  const taxProfile: QueryHandlerRegistration<{ id: string }, PartnerTaxProfileDto> = {
    query: GetPartnerTaxProfile,
    access: READ,
    async handle(input, ctx) {
      const row = await loadPartner(deps, ctx, String(input?.id ?? ''))
      return {
        kind: row.kind as PartnerKind,
        countryCode: row.country_code,
        taxNumber: row.tax_number,
        nationalId: row.national_id,
        taxOfficeId: row.tax_office_id,
        foreignTaxId: row.foreign_tax_id,
        isDesignatedBuyer: row.is_designated_buyer === 1,
      }
    },
  }

  const groups: QueryHandlerRegistration<Record<string, never>, PartnerGroupDto[]> = {
    query: ListPartnerGroups,
    access: READ,
    async handle() {
      const [rows, partners] = await Promise.all([
        deps.t.groups.find({}, { orderBy: [['code', 'asc']] }),
        deps.t.partners.find({}),
      ])
      return rows.map((g) => toGroup(g, partners.filter((p) => p.group_id === g.id).length))
    },
  }

  const group: QueryHandlerRegistration<{ id: string }, PartnerGroupDto> = {
    query: GetPartnerGroup,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, max: 64 }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }) {
      const row = await deps.t.groups.findOne({ id })
      if (!row) throw new NotFoundError(__('Cari grubu bulunamadı.'))
      return toGroup(row, await deps.t.partners.count({ group_id: id }))
    },
  }

  const byEmail: QueryHandlerRegistration<{ email: string }, ContactMatchDto | null> = {
    query: FindContactByEmail,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const email = r.text('email', { required: true, max: 254 }) ?? ''
      r.done()
      return { email }
    },
    async handle(input, ctx) {
      const email = input.email.trim().toLowerCase()
      const visible = await partnerScope(ctx)
      const partners = new Map((await deps.t.partners.find({ is_active: 1 })).filter(visible).map((p) => [p.id, p]))
      const same = (value: string) => value.trim().toLowerCase() === email
      const people = (await deps.t.people.find({})).filter((x) => partners.has(x.partner_id) && same(x.email))
      const ids = new Set(people.map((x) => x.partner_id))
      if (!ids.size) for (const p of partners.values()) if (same(p.email)) ids.add(p.id)
      const [id] = ids
      if (!id || ids.size > 1) return null
      const person = people.find((x) => x.is_primary === 1) ?? people[0]
      return { partnerId: id, partnerName: partners.get(id)!.name, personId: person?.id ?? null, personName: person?.name ?? '' }
    },
  }

  const SETS: readonly LookupSet[] = [
    'countries',
    'cities',
    'districts',
    'taxOffices',
    'currencies',
    'paymentTerms',
    'incoterms',
    'banks',
    'users',
  ]
  const lookups: QueryHandlerRegistration<
    {
      readonly sets: readonly LookupSet[]
      readonly cityCodes?: readonly string[]
      readonly includeInactiveBanks?: boolean
    },
    PartnerLookupsDto
  > = {
    query: GetPartnerLookups,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const sets = r.list('sets', { pattern: new RegExp(`^(${SETS.join('|')})$`) }) as LookupSet[]
      const cityCodes = r.list('cityCodes', { pattern: /^[A-Z]{2}-[A-Z0-9]{1,3}$/, max: 100 })
      const includeInactiveBanks = r.bool('includeInactiveBanks')
      r.done()
      return {
        sets,
        ...((input as { cityCodes?: unknown })?.cityCodes !== undefined ? { cityCodes } : {}),
        ...(includeInactiveBanks ? { includeInactiveBanks } : {}),
      }
    },
    async handle(input) {
      const want = new Set(input.sets)
      const l = deps.refs.lists
      const none = Promise.resolve([] as never[])
      const needCities = want.has('cities') || want.has('districts')
      const [countries, cities, taxOffices, currencies, paymentTerms, incoterms, banks, users] = await Promise.all([
        want.has('countries') ? l.countries() : none,
        needCities ? l.cities('TR') : none,
        want.has('taxOffices') ? l.taxOffices() : none,
        want.has('currencies') ? l.currencies() : none,
        want.has('paymentTerms') ? l.paymentTerms() : none,
        want.has('incoterms') ? l.incoterms() : none,
        want.has('banks') ? l.banks(input.includeInactiveBanks === true) : none,
        want.has('users') ? l.users() : none,
      ])
      let districts: PartnerLookupsDto['districts'] = []
      if (want.has('districts')) {
        const cityName = new Map(cities.map((c) => [c.code, c.name]))
        const codes = input.cityCodes ?? cities.map((c) => c.code)
        const lists = await Promise.all(
          codes.map(async (cityCode) =>
            (await l.districts(cityCode)).map((d) => ({ ...d, cityCode, cityName: cityName.get(cityCode) ?? '' }))
          )
        )
        districts = lists.flat()
      }
      return {
        countries,
        cities: want.has('cities') ? cities : [],
        districts,
        taxOffices,
        currencies,
        paymentTerms,
        incoterms,
        banks,
        users,
      }
    },
  }

  return [list, page, names, bankAccounts, find, get, addresses, taxProfile, groups, group, byEmail, lookups, customFields]
}

const toGroup = (g: GroupRow, partnerCount: number): PartnerGroupDto => ({
  id: g.id,
  code: g.code,
  name: g.name,
  parentId: g.parent_id,
  partnerCount,
  version: g.version,
})

// --- Komutlar ----------------------------------------------------------------------------

function readChild(input: unknown) {
  const r = new InputReader(input)
  const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
  const id = r.text('id', { pattern: ID })
  return { r, partnerId, ...opt('id', id) }
}

export function contactsCommandHandlers(deps: ContactsDeps) {
  const create: CommandHandlerRegistration<PartnerInput, PartnerDto> = {
    command: CreatePartner,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readPartner(r)
      r.done()
      return withCustom(value, input)
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      await checkPartner(deps, companyId, input)
      const settings = await assertRequiredContact(deps, input)
      await assertUniqueIdentity(deps, companyId, input)
      if (input.code && (await deps.t.partners.findOne({ code: input.code })))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod başka bir caride kullanılıyor') }])
      const code = input.code ?? (await ctx.sequences.next(PARTNER_SEQUENCE.code))
      const now = ctx.now().toISOString()
      const row: PartnerRow = {
        id: ctx.newId(),
        company_id: companyId,
        code,
        ...partnerColumns(input),
        credit_limit: input.roles.includes('customer') ? settings.default_credit_limit : null,
        credit_limit_currency: input.roles.includes('customer') ? settings.default_credit_currency : null,
        risk_status: 'normal',
        blocked_reason: '',
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.partners.insert(row)
      if (input.segmentIds) await setPartnerSegments(deps, ctx, row.id, input.segmentIds)
      if (input.custom) await ctx.customFields.set(PARTNER_RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource('contacts.partner', row.id)
      await notifyDuplicates(deps, ctx, row, settings)
      ctx.publish(
        PartnerCreatedV1,
        { partnerId: row.id, code, name: row.name, roles: rolesOf(row) },
        { aggregateId: row.id }
      )
      return toPartner(row)
    },
  }

  const update: CommandHandlerRegistration<PartnerInput & { id: string; version: number }, PartnerDto> = {
    command: UpdatePartner,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readPartner(r)
      r.done()
      return { ...withCustom(value, input), id, version }
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const before = await lockPartner(deps, ctx, input.id)
      const isActive = input.isActive ?? before.is_active === 1
      assertWritable(before, isActive && before.is_active !== 1)
      await checkPartner(deps, companyId, input)
      await assertRequiredContact(deps, input)
      await assertUniqueIdentity(deps, companyId, { ...input, isActive }, before.id)
      if (input.code && input.code !== before.code && (await deps.t.partners.findOne({ code: input.code })))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod başka bir caride kullanılıyor') }])
      const patch = {
        ...partnerColumns(input),
        code: input.code ?? before.code,
        is_active: isActive ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const { names: changed, diff } = changedFields(before, patch)
      const version = await deps.t.partners.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) {
        const was = await ctx.customFields.values(PARTNER_RESOURCE, before.id)
        const now = await ctx.customFields.set(PARTNER_RESOURCE, before.id, input.custom, { complete: true })
        for (const code of new Set([...Object.keys(was), ...Object.keys(now)])) {
          if (JSON.stringify(was[code]) === JSON.stringify(now[code])) continue
          diff[`custom.${code}`] = { before: was[code] ?? null, after: now[code] ?? null }
          changed.push(`custom.${code}`)
        }
      }
      const segments = input.segmentIds ? await setPartnerSegments(deps, ctx, before.id, input.segmentIds) : undefined
      if (segments) {
        diff.segments = segments
        changed.push('segmentIds')
      }
      ctx.audit.resource('contacts.partner', before.id, diff)
      if (changed.length > 0)
        ctx.publish(PartnerUpdatedV1, { partnerId: before.id, changed }, { aggregateId: before.id })
      return toPartner({ ...before, ...patch, version })
    },
  }

  const saveAddress: CommandHandlerRegistration<AddressInput, AddressDto> = {
    command: SavePartnerAddress,
    access: UPDATE,
    validate(input) {
      const { r, partnerId, id } = readChild(input)
      const type = r.text('type', { required: true }) ?? ''
      if (type && !ADDRESS_TYPES.includes(type as AddressTypeDto)) r.issues.push({ path: 'type', message: __('geçersiz') })
      const isDefault = r.bool('isDefault')
      const value: AddressInput = {
        partnerId,
        ...(id ? { id } : {}),
        type: type as AddressTypeDto,
        ...opt('name', r.text('name', { max: 100 })),
        line1: r.text('line1', { required: true, max: 250 }) ?? '',
        ...opt('line2', r.text('line2', { max: 250 })),
        ...opt('cityCode', r.text('cityCode', { max: 10, pattern: /^[A-Z]{2}-[A-Z0-9]{1,3}$/ })),
        ...opt('districtId', r.text('districtId', { pattern: ID })),
        ...opt('postalCode', r.text('postalCode', { max: 12 })),
        countryCode: r.text('countryCode', { required: true, pattern: COUNTRY }) ?? '',
        ...(isDefault === undefined ? {} : { isDefault }),
        ...opt('deliveryNotes', r.text('deliveryNotes', { max: 500 })),
      }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const partner = await lockPartner(deps, ctx, input.partnerId)
      assertWritable(partner)
      const issues: Array<{ path: string; message: string }> = []
      if (!(await deps.refs.country(input.countryCode))) issues.push({ path: 'countryCode', message: __('listede yok') })
      if (input.cityCode && !(await deps.refs.city(input.cityCode, input.countryCode)))
        issues.push({ path: 'cityCode', message: __('seçilen ülkede böyle bir il yok') })
      if (input.districtId && (!input.cityCode || !(await deps.refs.district(input.districtId, input.cityCode))))
        issues.push({ path: 'districtId', message: __('seçilen ilde böyle bir ilçe yok') })
      if (input.countryCode === 'TR' && !input.cityCode)
        issues.push({ path: 'cityCode', message: __('Türkiye adresinde zorunlu') })
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const existing = await deps.t.addresses.find({ partner_id: partner.id })
      const now = ctx.now().toISOString()
      const sameType = existing.filter((a) => a.type === input.type)
      const columns = {
        type: input.type,
        name: input.name ?? '',
        line1: input.line1,
        line2: input.line2 ?? '',
        district_id: input.districtId ?? null,
        city_code: input.cityCode ?? null,
        postal_code: input.postalCode ?? '',
        country_code: input.countryCode,
        // Türünün ilk adresi kendiliğinden varsayılandır.
        is_default: input.isDefault || sameType.filter((a) => a.id !== input.id).length === 0 ? 1 : 0,
        delivery_notes: input.deliveryNotes ?? '',
        updated_at: now,
      }
      let row: AddressRow
      if (input.id) {
        const current = existing.find((a) => a.id === input.id)
        if (!current) throw new NotFoundError(__('Adres bulunamadı.'))
        await deps.t.addresses.update({ id: current.id }, columns)
        row = { ...current, ...columns }
      } else {
        row = { id: ctx.newId(), company_id: companyId, partner_id: partner.id, ...columns, created_at: now }
        await deps.t.addresses.insert(row)
      }
      if (row.is_default)
        await clearDefaults(sameType, row.id, (id) => deps.t.addresses.update({ id }, { is_default: 0 }))
      await touchPartner(deps, ctx, partner, 'addresses')
      ctx.audit.resource('contacts.partner', partner.id, { addresses: { after: 'changed' } })
      return toAddress(row)
    },
  }

  const removeChild = (
    command: typeof RemovePartnerAddress,
    table: ContactsTables['addresses'] | ContactsTables['people'] | ContactsTables['bankAccounts'],
    field: string,
    label: string
  ): CommandHandlerRegistration<{ partnerId: string; id: string }, void> => ({
    command,
    access: UPDATE,
    validate(input) {
      const { r, partnerId, id } = readChild(input)
      if (!id) r.issues.push({ path: 'id', message: __('zorunlu') })
      r.done()
      return { partnerId, id: id ?? '' }
    },
    async handle(input, ctx) {
      const partner = await lockPartner(deps, ctx, input.partnerId)
      assertWritable(partner)
      const removed = await table.delete({ id: input.id, partner_id: partner.id })
      if (removed === 0) throw new NotFoundError(__('{label} bulunamadı.', { label }))
      await touchPartner(deps, ctx, partner, field)
      ctx.audit.resource('contacts.partner', partner.id, { [field]: { after: 'removed' } })
    },
  })

  const savePerson: CommandHandlerRegistration<PersonInput, PersonDto> = {
    command: SavePartnerPerson,
    access: UPDATE,
    validate(input) {
      const { r, partnerId, id } = readChild(input)
      const isPrimary = r.bool('isPrimary')
      const roles = r.list('roles', { pattern: new RegExp(`^(${PERSON_ROLES.join('|')})$`) }) as PersonRoleDto[]
      const value: PersonInput = {
        partnerId,
        ...(id ? { id } : {}),
        name: r.text('name', { required: true, max: 120 }) ?? '',
        ...opt('title', r.text('title', { max: 80 })),
        ...opt('department', r.text('department', { max: 80 })),
        ...opt('email', r.text('email', { max: 254, pattern: EMAIL, patternMessage: __('geçerli bir e-posta değil') })),
        ...opt('phone', r.text('phone', { max: 30 })),
        ...opt('mobile', r.text('mobile', { max: 30 })),
        ...(isPrimary === undefined ? {} : { isPrimary }),
        roles,
      }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const partner = await lockPartner(deps, ctx, input.partnerId)
      assertWritable(partner)
      const existing = await deps.t.people.find({ partner_id: partner.id })
      const now = ctx.now().toISOString()
      const columns = {
        name: input.name,
        title: input.title ?? '',
        department: input.department ?? '',
        email: input.email ?? '',
        phone: input.phone ?? '',
        mobile: input.mobile ?? '',
        is_primary: input.isPrimary || existing.filter((p) => p.id !== input.id).length === 0 ? 1 : 0,
        roles: (input.roles ?? []).join(','),
        updated_at: now,
      }
      let row: PersonRow
      if (input.id) {
        const current = existing.find((p) => p.id === input.id)
        if (!current) throw new NotFoundError(__('İletişim kişisi bulunamadı.'))
        await deps.t.people.update({ id: current.id }, columns)
        row = { ...current, ...columns }
      } else {
        row = { id: ctx.newId(), company_id: companyId, partner_id: partner.id, ...columns, created_at: now }
        await deps.t.people.insert(row)
      }
      if (row.is_primary)
        for (const p of existing)
          if (p.id !== row.id && p.is_primary === 1) await deps.t.people.update({ id: p.id }, { is_primary: 0 })
      await touchPartner(deps, ctx, partner, 'people')
      ctx.audit.resource('contacts.partner', partner.id, { people: { after: 'changed' } })
      return toPerson(row)
    },
  }

  const saveBank: CommandHandlerRegistration<BankAccountInput, BankAccountDto> = {
    command: SavePartnerBankAccount,
    access: UPDATE,
    validate(input) {
      const { r, partnerId, id } = readChild(input)
      const ibanRaw = r.text('iban', { required: true, max: 42 }) ?? ''
      const iban = normalizeIban(ibanRaw)
      if (iban) {
        const issue = ibanIssue(iban)
        if (issue) r.issues.push({ path: 'iban', message: issue })
      }
      const isDefault = r.bool('isDefault')
      const value: BankAccountInput = {
        partnerId,
        ...(id ? { id } : {}),
        ...opt('bankId', r.text('bankId', { pattern: ID })),
        ...opt('branchName', r.text('branchName', { max: 100 })),
        iban,
        ...opt('accountNo', r.text('accountNo', { max: 34 })),
        currencyCode: r.text('currencyCode', { required: true, pattern: CURRENCY }) ?? '',
        ...(isDefault === undefined ? {} : { isDefault }),
      }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const partner = await lockPartner(deps, ctx, input.partnerId)
      assertWritable(partner)
      const issues: Array<{ path: string; message: string }> = []
      if (input.bankId && !(await deps.refs.bank(input.bankId))) issues.push({ path: 'bankId', message: __('listede yok') })
      if (!(await deps.refs.currency(input.currencyCode))) issues.push({ path: 'currencyCode', message: __('listede yok') })
      const existing = await deps.t.bankAccounts.find({ partner_id: partner.id })
      if (existing.some((b) => b.iban === input.iban && b.id !== input.id))
        issues.push({ path: 'iban', message: __('bu IBAN bu caride zaten kayıtlı') })
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const now = ctx.now().toISOString()
      const sameCurrency = existing.filter((b) => b.currency_code === input.currencyCode)
      const columns = {
        bank_id: input.bankId ?? null,
        branch_name: input.branchName ?? '',
        iban: input.iban,
        account_no: input.accountNo ?? '',
        currency_code: input.currencyCode,
        is_default: input.isDefault || sameCurrency.filter((b) => b.id !== input.id).length === 0 ? 1 : 0,
        updated_at: now,
      }
      let row: BankAccountRow
      if (input.id) {
        const current = existing.find((b) => b.id === input.id)
        if (!current) throw new NotFoundError(__('Banka hesabı bulunamadı.'))
        await deps.t.bankAccounts.update({ id: current.id }, columns)
        row = { ...current, ...columns }
      } else {
        row = { id: ctx.newId(), company_id: companyId, partner_id: partner.id, ...columns, created_at: now }
        await deps.t.bankAccounts.insert(row)
      }
      if (row.is_default)
        await clearDefaults(sameCurrency, row.id, (id) => deps.t.bankAccounts.update({ id }, { is_default: 0 }))
      await touchPartner(deps, ctx, partner, 'bankAccounts')
      ctx.audit.resource('contacts.partner', partner.id, { bankAccounts: { after: 'changed' } })
      return toBankAccount(row)
    },
  }

  const readGroup = (r: InputReader): PartnerGroupInput => {
    const code = (r.text('code', { required: true, max: 20 }) ?? '').toUpperCase()
    if (code && !/^[A-Z0-9_-]+$/.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
    return {
      code,
      name: r.text('name', { required: true, max: 100 }) ?? '',
      ...opt('parentId', r.text('parentId', { pattern: ID })),
    }
  }

  const checkGroup = async (companyId: string, input: PartnerGroupInput, selfId?: string) => {
    const all = await deps.t.groups.find({})
    const issues: Array<{ path: string; message: string }> = []
    if (all.some((g) => g.code === input.code && g.id !== selfId))
      issues.push({ path: 'code', message: __('bu kod kullanılıyor') })
    if (input.parentId) {
      const byId = new Map(all.map((g) => [g.id, g]))
      if (!byId.has(input.parentId)) issues.push({ path: 'parentId', message: __('listede yok') })
      // Döngü denetimi: üst grup zinciri kendisine dönmemeli.
      let cursor: string | null | undefined = input.parentId
      for (let i = 0; cursor && i < 50; i++) {
        if (cursor === selfId) {
          issues.push({ path: 'parentId', message: __('grup kendi alt grubunun altına taşınamaz') })
          break
        }
        cursor = byId.get(cursor)?.parent_id
      }
    }
    if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  }

  const createGroup: CommandHandlerRegistration<PartnerGroupInput, PartnerGroupDto> = {
    command: CreatePartnerGroup,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const value = readGroup(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      await checkGroup(companyId, input)
      const now = ctx.now().toISOString()
      const row: GroupRow = {
        id: ctx.newId(),
        company_id: companyId,
        code: input.code,
        name: input.name,
        parent_id: input.parentId ?? null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.groups.insert(row)
      ctx.audit.resource('contacts.group', row.id)
      return toGroup(row, 0)
    },
  }

  const updateGroup: CommandHandlerRegistration<PartnerGroupInput & { id: string; version: number }, PartnerGroupDto> =
    {
      command: UpdatePartnerGroup,
      access: SETTINGS,
      validate(input) {
        const r = new InputReader(input)
        const id = r.text('id', { required: true, pattern: ID }) ?? ''
        const version = r.int('version', { required: true, min: 1 }) ?? 0
        const value = readGroup(r)
        r.done()
        return { ...value, id, version }
      },
      async handle(input, ctx) {
        const companyId = ctx.companyId!
        const before = await deps.t.groups.lockForUpdate({ id: input.id })
        if (!before) throw new NotFoundError(__('Cari grubu bulunamadı.'))
        await checkGroup(companyId, input, before.id)
        const patch = {
          code: input.code,
          name: input.name,
          parent_id: input.parentId ?? null,
          updated_at: ctx.now().toISOString(),
        }
        const version = await deps.t.groups.updateVersioned({ id: before.id }, input.version, patch)
        ctx.audit.resource('contacts.group', before.id)
        const count = await deps.t.partners.count({ group_id: before.id })
        return toGroup({ ...before, ...patch, version }, count)
      },
    }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePartner,
    access: { permission: 'contacts.partner.delete' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await lockPartner(deps, ctx, input.id)
      // Belge tutan modüller (sales, finance...) bu noktada "hayır" der; o zaman kart pasife alınmalıdır.
      await ctx.extensions.require(PartnerDeleteCheck, { partnerId: row.id })
      await deps.t.addresses.delete({ partner_id: row.id })
      await deps.t.people.delete({ partner_id: row.id })
      await deps.t.bankAccounts.delete({ partner_id: row.id })
      await deps.t.partnerSegments.delete({ partner_id: row.id })
      for (const c of await deps.t.consents.find({ partner_id: row.id })) if (c.document_file_id) await ctx.files.hide(c.document_file_id)
      await deps.t.consents.delete({ partner_id: row.id })
      await ctx.customFields.remove(PARTNER_RESOURCE, row.id)
      await deps.t.partners.delete({ id: row.id })
      ctx.audit.resource('contacts.partner', row.id, {
        code: { before: row.code, after: null },
        name: { before: row.name, after: null },
      })
    },
  }

  return [
    create,
    update,
    remove,
    saveAddress,
    removeChild(RemovePartnerAddress, deps.t.addresses, 'addresses', __('Adres')),
    savePerson,
    removeChild(RemovePartnerPerson, deps.t.people, 'people', __('İletişim kişisi')),
    saveBank,
    removeChild(RemovePartnerBankAccount, deps.t.bankAccounts, 'bankAccounts', __('Banka hesabı')),
    createGroup,
    updateGroup,
  ]
}
