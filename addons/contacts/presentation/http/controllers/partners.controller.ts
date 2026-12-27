/**
 * Cari listeleri ve cari kartı (Modül Kitapçığı contacts, "Ekranlar ve menü").
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import {
  bulkMessage,
  localDate,
  pageGrid,
  pageRequest,
  respond,
  type CustomFieldDefinition,
  type CustomFieldValue,
  type HttpRequestContext,
  type HttpResponse,
} from '@atlas/sdk'
import {
  CreatePartner,
  DeletePartner,
  GetPartner,
  GetPartnerCustomFields,
  GetPartnerLookups,
  ListPartnerConsents,
  ListSegments,
  ListPartnerGroups,
  UpdatePartner,
  PartnerPanel,
  PagePartners,
  type PartnerDetailDto,
  type PartnerInput,
  type PartnerKindDto,
  type PartnerRoleDto,
} from '../../../contracts/index.ts'
import { partnerListState, CLEAR } from './bulk.controller.ts'
import { CHANNEL_LABELS, CONSENT_LABELS, CONSENT_TYPES, consentBadge } from '../consent-labels.ts'
import { flag, formFailure, list, str, type FormFailure } from '../form-errors.ts'

export const KIND_LABELS: Record<PartnerKindDto, string> = translated({ company: 'Tüzel kişi', person: 'Gerçek kişi' })
export const ROLE_LABELS: Record<PartnerRoleDto, string> = translated({
  customer: 'Müşteri',
  supplier: 'Tedarikçi',
  prospect: 'Potansiyel',
})
export const ROLE_BADGES: Record<PartnerRoleDto, string> = { customer: 'brand', supplier: 'info', prospect: 'neutral' }
export const RISK_LABELS = translated({ normal: 'Normal', watch: 'İzlemede', blocked: 'Bloke' } as const)
export const RISK_BADGES = { normal: 'success', watch: 'warning', blocked: 'danger' } as const
export const ADDRESS_TYPE_LABELS = translated({
  invoice: 'Fatura',
  delivery: 'Sevk',
  head_office: 'Merkez',
  branch: 'Şube',
  other: 'Diğer',
} as const)
export const PERSON_ROLE_LABELS = translated({
  purchasing: 'Satın alma',
  accounting: 'Muhasebe',
  logistics: 'Lojistik',
  management: 'Yönetim',
} as const)

const saved = (ctx: HttpRequestContext) =>
  ctx.query.saved === '1'
    ? { saved: __('Cari kaydedildi.') }
    : ctx.query.saved === 'child'
      ? { saved: __('Değişiklik kaydedildi.') }
      : ctx.query.saved === 'removed'
        ? { saved: __('Kayıt silindi.') }
        : ctx.query.saved === 'deleted'
          ? { saved: __('Cari silindi.') }
          : ctx.query.saved === 'risk'
            ? { saved: __('Risk bilgisi kaydedildi.') }
            : ctx.query.saved === 'consent'
              ? { saved: __('İzin kaydı eklendi.') }
            : ctx.query.saved === 'merged'
              ? { saved: __('Kartlar birleştirildi; birleşen kart pasife alındı.') }
              : ctx.query.saved === 'anonymized'
                ? { saved: __('Kart KVKK gereği anonimleştirildi.') }
                : {}

// --- Listeler ----------------------------------------------------------------------------

const LIST_TITLES: Record<string, { title: string; route: string; empty: string }> = translated({
  all: { title: 'Tüm cariler', route: 'partners.index', empty: 'Henüz cari yok' },
  customer: { title: 'Müşteriler', route: 'partners.customers', empty: 'Henüz müşteri yok' },
  supplier: { title: 'Tedarikçiler', route: 'partners.suppliers', empty: 'Henüz tedarikçi yok' },
  prospect: { title: 'Potansiyel müşteriler', route: 'partners.prospects', empty: 'Henüz potansiyel müşteri yok' },
})

const FIELDS = translated([
  { value: 'name', label: 'Unvan' },
  { value: 'code', label: 'Kod' },
  { value: 'taxId', label: 'VKN / TCKN' },
  { value: 'phone', label: 'Telefon' },
])

async function partnerList(ctx: HttpRequestContext, role?: PartnerRoleDto): Promise<HttpResponse> {
  const includeInactive = ctx.query.inactive === '1'
  const segmentId = str(ctx.query.segment)
  const groupId = str(ctx.query.group)
  const grid = pageRequest(ctx.query, FIELDS)
  const [page, groups, cities, canCreate, canExport, canImport, segments, canUpdate] = await Promise.all([
    ctx.queries.ask(PagePartners, { ...(role ? { role } : {}), ...(includeInactive ? { includeInactive } : {}), ...(segmentId ? { segmentId } : {}), ...(groupId ? { groupId } : {}), grid }),
    ctx.queries.ask(ListPartnerGroups, {}),
    ctx.queries.ask(GetPartnerLookups, { sets: ['cities'] }),
    ctx.can('contacts.partner.create'),
    ctx.can('contacts.partner.export'),
    ctx.can('contacts.partner.import'),
    ctx.queries.ask(ListSegments, {}),
    ctx.can('contacts.partner.update'),
  ])
  // Seçenekler yalnızca toplu güncelleme penceresinde gerekir.
  const lk = canUpdate ? await ctx.queries.ask(GetPartnerLookups, { sets: ['users', 'paymentTerms'] }) : undefined
  const clearable = (options: Array<{ value: string; label: string }>, clear: string) => [{ value: CLEAR, label: clear }, ...options]
  const meta = LIST_TITLES[role ?? 'all']!
  const groupName = new Map(groups.map((g) => [g.id, g.name]))
  const cityName = new Map(cities.cities.map((c) => [c.code, c.name]))
  const here = ctx.url(meta.route)
  return respond.view('contacts::partners/index', {
    ...saved(ctx),
    title: meta.title,
    empty: meta.empty,
    role: role ?? null,
    includeInactive,
    ...pageGrid(grid, page, FIELDS, (p) => ({
      ...p,
      groupName: p.groupId ? (groupName.get(p.groupId) ?? '') : '',
      cityName: cityName.get(p.cityCode) ?? '',
      roleBadges: p.roles.map((r) => ({ text: ROLE_LABELS[r], variant: ROLE_BADGES[r] })),
    })),
    riskLabels: RISK_LABELS,
    riskBadges: RISK_BADGES,
    kindLabels: KIND_LABELS,
    filterName: [groupName.get(groupId), segments.find((s) => s.id === segmentId)?.name].filter(Boolean).join(' · '),
    message: bulkMessage(ctx.query),
    bulk: lk && {
      id: 'update',
      modal: 'bulk_update',
      text: __('Toplu güncelle'),
      href: ctx.url('partners.bulk'),
      back: partnerListState(ctx.query, role),
      groups: clearable(groups.map((g) => ({ value: g.id, label: g.name })), __('Grubu kaldır')),
      users: clearable(lk.users.map((u) => ({ value: u.id, label: u.name })), __('Temsilciyi kaldır')),
      terms: clearable(lk.paymentTerms.map((t) => ({ value: t.id, label: t.name })), __('Koşulu kaldır')),
      segments: segments.map((s) => ({ value: s.id, label: s.name })),
    },
    canCreate,
    canExport,
    canImport,
    links: {
      export: `${ctx.url('partners.export')}${role ? `?role=${role}` : ''}`,
      import: ctx.url('partners.import'),
      create: `${ctx.url('partners.new')}${role ? `?role=${role}` : ''}`,
      toggleInactive: includeInactive ? here : `${here}?inactive=1`,
      show: (id: string) => ctx.url('partners.show', { id }),
    },
  })
}

export const index = (ctx: HttpRequestContext) => partnerList(ctx)
export const customers = (ctx: HttpRequestContext) => partnerList(ctx, 'customer')
export const suppliers = (ctx: HttpRequestContext) => partnerList(ctx, 'supplier')
export const prospects = (ctx: HttpRequestContext) => partnerList(ctx, 'prospect')

// --- Cari kartı --------------------------------------------------------------------------

async function lookups(ctx: HttpRequestContext) {
  const [lk, groups, segments] = await Promise.all([
    ctx.queries.ask(GetPartnerLookups, {
      sets: ['countries', 'taxOffices', 'currencies', 'paymentTerms', 'incoterms', 'users'],
    }),
    ctx.queries.ask(ListPartnerGroups, {}),
    ctx.queries.ask(ListSegments, {}),
  ])
  const { countries, taxOffices, currencies, paymentTerms: terms, incoterms, users } = lk
  return {
    countryOptions: countries.map((c) => ({ value: c.code, label: c.name, sublabel: c.code })),
    taxOfficeOptions: taxOffices.map((o) => ({ value: o.id, label: o.name, sublabel: `${o.cityName} · ${o.code}` })),
    currencyOptions: currencies.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })),
    termOptions: terms.map((t) => ({ value: t.id, label: t.name, sublabel: t.summary })),
    incotermOptions: incoterms.map((i) => ({ value: i.code, label: `${i.code} · ${i.name}` })),
    groupOptions: groups.map((g) => ({ value: g.id, label: g.name, sublabel: g.code })),
    segmentOptions: segments.map((s) => ({ value: s.id, label: s.name })),
    userOptions: users.map((u) => ({ value: u.id, label: u.name })),
    names: {
      user: new Map(users.map((u) => [u.id, u.name])),
      country: new Map(countries.map((c) => [c.code, c.name])),
      taxOffice: new Map(taxOffices.map((o) => [o.id, `${o.name} (${o.cityName})`])),
      term: new Map(terms.map((t) => [t.id, t.name])),
      group: new Map(groups.map((g) => [g.id, g.name])),
    },
  }
}

/** Kartın alt tablolarında gösterilen adlar (il, ilçe, banka). */
async function childNames(ctx: HttpRequestContext, partner: PartnerDetailDto) {
  const cityCodes = [...new Set(partner.addresses.map((a) => a.cityCode).filter((c): c is string => !!c))]
  const lk = await ctx.queries.ask(GetPartnerLookups, {
    sets: ['cities', 'districts', ...(partner.bankAccounts.length ? (['banks'] as const) : [])],
    cityCodes,
    includeInactiveBanks: true,
  })
  const city = new Map(lk.cities.map((c) => [c.code, c.name]))
  const district = new Map(lk.districts.map((d) => [d.id, d.name]))
  const bank = new Map(lk.banks.map((b) => [b.id, b.name]))
  return {
    addresses: partner.addresses.map((a) => ({
      ...a,
      typeLabel: ADDRESS_TYPE_LABELS[a.type],
      place: [a.districtId ? district.get(a.districtId) : '', a.cityCode ? city.get(a.cityCode) : '']
        .filter(Boolean)
        .join(' / '),
    })),
    people: partner.people.map((p) => ({ ...p, roleText: p.roles.map((r) => PERSON_ROLE_LABELS[r]).join(', ') })),
    bankAccounts: partner.bankAccounts.map((b) => ({
      ...b,
      bankName: b.bankId ? (bank.get(b.bankId) ?? '') : '',
      ibanText: b.iban.replace(/(.{4})/g, '$1 ').trim(),
    })),
  }
}

type Values = Record<string, unknown>

const formValues = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  kind: str(ctx.body.kind),
  name: str(ctx.body.name),
  shortName: str(ctx.body.shortName),
  countryCode: str(ctx.body.countryCode),
  taxNumber: str(ctx.body.taxNumber),
  nationalId: str(ctx.body.nationalId),
  taxOfficeId: str(ctx.body.taxOfficeId),
  foreignTaxId: str(ctx.body.foreignTaxId),
  roles: list(ctx.body.roles),
  groupId: str(ctx.body.groupId),
  segmentIds: list(ctx.body.segmentIds),
  salesRepUserId: str(ctx.body.salesRepUserId),
  currencyCode: str(ctx.body.currencyCode),
  paymentTermCustomerId: str(ctx.body.paymentTermCustomerId),
  paymentTermSupplierId: str(ctx.body.paymentTermSupplierId),
  incoterm: str(ctx.body.incoterm),
  email: str(ctx.body.email),
  phone: str(ctx.body.phone),
  website: str(ctx.body.website),
  mersisNo: str(ctx.body.mersisNo),
  notes: str(ctx.body.notes),
  isDesignatedBuyer: flag(ctx.body.isDesignatedBuyer),
  isActive: flag(ctx.body.isActive),
})

/** Özel alan değerinin özet metni (bölüm başlığında). */
function customText(d: CustomFieldDefinition, v: CustomFieldValue | undefined): string {
  if (v === undefined || v === '') return '–'
  if (typeof v === 'boolean') return v ? __('Evet') : __('Hayır')
  const label = (x: string) => d.options.find((o) => o.value === x)?.label ?? x
  if (Array.isArray(v)) return v.map(label).join(', ') || '–'
  if (d.type === 'decimal') return formatAmount(String(v))
  if (d.type === 'date') return String(v).split('-').reverse().join('.')
  return label(String(v))
}

/**
 * Formdan gelen `custom[kod]` değerlerini alan tanımına göre toplar: çoklu seçim liste, diğerleri
 * tek değer (evet/hayır için gizli "false" ile işaretli kutunun son değeri). Tanım yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetPartnerCustomFields, {})
  if (definitions.length === 0) return undefined
  const body =
    ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  const out: Record<string, unknown> = {}
  for (const d of definitions) {
    const raw = body[d.code]
    if (d.type === 'multiselect') out[d.code] = list(raw)
    else out[d.code] = Array.isArray(raw) ? raw[raw.length - 1] : (raw ?? null)
  }
  return out
}

function toInput(v: Values): PartnerInput {
  const text = (k: string) => (typeof v[k] === 'string' && v[k] !== '' ? { [k]: v[k] as string } : {})
  return {
    ...text('code'),
    kind: (v.kind as PartnerKindDto) || 'company',
    name: str(v.name),
    countryCode: str(v.countryCode),
    roles: (v.roles as PartnerRoleDto[]) ?? [],
    ...text('shortName'),
    ...text('taxNumber'),
    ...text('nationalId'),
    ...text('taxOfficeId'),
    ...text('foreignTaxId'),
    ...text('groupId'),
    segmentIds: (v.segmentIds as string[]) ?? [],
    ...text('salesRepUserId'),
    ...text('currencyCode'),
    ...text('paymentTermCustomerId'),
    ...text('paymentTermSupplierId'),
    ...text('incoterm'),
    ...text('email'),
    ...text('phone'),
    ...text('website'),
    ...text('mersisNo'),
    ...text('notes'),
    ...(v.isDesignatedBuyer ? { isDesignatedBuyer: true } : {}),
    ...(v.custom ? { custom: v.custom as Record<string, unknown> } : {}),
  }
}

/** 150000.00 → 150.000,00 */
export function formatAmount(value: string): string {
  const [int = '0', frac = ''] = value.split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return frac ? `${grouped},${frac}` : grouped
}

export async function partnerForm(
  ctx: HttpRequestContext,
  data: { partner?: PartnerDetailDto; values: Values },
  extra: { failure?: FormFailure; saved?: string; creditFailure?: FormFailure; creditValues?: Values; consentFailure?: FormFailure; consentValues?: Values },
  status?: number
): Promise<HttpResponse> {
  const partner = data.partner
  const [l, canUpdate, canRisk, canDelete, canMerge, canAnonymize, children, custom] = await Promise.all([
    lookups(ctx),
    partner ? ctx.can('contacts.partner.update') : Promise.resolve(true),
    partner ? ctx.can('contacts.partner.risk') : Promise.resolve(false),
    partner ? ctx.can('contacts.partner.delete') : Promise.resolve(false),
    partner ? ctx.can('contacts.partner.merge') : Promise.resolve(false),
    partner ? ctx.can('contacts.partner.anonymize') : Promise.resolve(false),
    partner ? childNames(ctx, partner) : Promise.resolve(undefined),
    ctx.queries.ask(GetPartnerCustomFields, partner ? { id: partner.id } : {}),
  ])
  const customErrors: Record<string, string> = {}
  for (const [path, message] of Object.entries(extra.failure?.fields ?? {}))
    if (path.startsWith('custom.')) customErrors[path.slice(7)] = message
  const id = partner?.id ?? ''
  const childLinks = (kind: 'addresses' | 'people' | 'bank-accounts') => ({
    create: partner ? ctx.url(`${kind}.new`, { id }) : '',
    show: (childId: string) => ctx.url(`${kind}.show`, { id, childId }),
  })
  const invoice = partner?.addresses.find((a) => a.type === 'invoice' && a.isDefault)
  const primary = partner?.people.find((p) => p.isPrimary)
  const existing = extra.failure?.existingPartnerId
  const consents = partner ? await ctx.queries.ask(ListPartnerConsents, { partnerId: partner.id }) : []
  const panels = partner ? await ctx.panels(PartnerPanel, { partnerId: partner.id }) : []
  return respond.view(
    'contacts::partners/form',
    {
      panels,
      ...data,
      ...extra,
      canEdit: partner ? canUpdate && !partner.anonymizedAt : true,
      canRisk: canRisk && !partner?.anonymizedAt,
      canDelete,
      // Süreç: birleştirme etkin karta, anonimleştirme yalnızca gerçek kişi kartına.
      canMerge: !!partner && canMerge && partner.isActive && !partner.anonymizedAt,
      canAnonymize: !!partner && canAnonymize && partner.kind === 'person' && !partner.anonymizedAt,
      riskOpen:
        Boolean(extra.creditFailure) ||
        ctx.query.saved === 'risk' ||
        (partner ? partner.riskStatus !== 'normal' : false),
      children,
      customFields: {
        // Zorunlu ama boş alan varsa bölüm açık gelir (kapalı bölümdeki zorunlu alan formu sessizce durdurmasın).
        open:
          Object.keys(customErrors).length > 0 ||
          custom.definitions.some((d) => d.required && customText(d, custom.values[d.code]) === '–'),
        summary: custom.definitions
          .slice(0, 3)
          .map((d) => ({ label: d.label, value: customText(d, custom.values[d.code]) })),
        definitions: custom.definitions,
        values: (data.values.custom as Record<string, unknown> | undefined) ?? custom.values,
        errors: customErrors,
      },
      consents: {
        // Özet carinin kendi izinleridir; kişilerin izinleri tabloda.
        summary: CONSENT_TYPES.map((t) => {
          const own = consents.find((c) => c.current && !c.personId && c.type === t)
          return { label: CONSENT_LABELS[t], value: consentBadge(t, own ? own.granted : null).text }
        }),
        rows: consents.map((c) => ({
          ...c,
          typeText: CONSENT_LABELS[c.type],
          badge: consentBadge(c.type, c.granted),
          who: c.personId ? c.personName : __('Carinin kendisi'),
          dateText: c.grantedAt.split('-').reverse().join('.'),
          channelText: CHANNEL_LABELS[c.channel],
          documentHref: c.documentName ? ctx.url('consents.document', { id: c.id }) : '',
        })),
        values: extra.consentValues ?? { type: 'disclosure', granted: 'true', grantedAt: localDate(new Date()), channel: 'form', personId: '', note: '' },
        typeOptions: CONSENT_TYPES.map((value) => ({ value, label: CONSENT_LABELS[value] })),
        channelOptions: Object.entries(CHANNEL_LABELS).map(([value, label]) => ({ value, label })),
        personOptions: (partner?.people ?? []).map((x) => ({ value: x.id, label: x.name })),
        open: Boolean(extra.consentFailure) || ctx.query.saved === 'consent',
      },
      riskOptions: Object.entries(RISK_LABELS).map(([value, label]) => ({ value, label })),
      creditValues: extra.creditValues ?? {
        creditLimit: partner?.creditLimit ?? '',
        currency: partner?.creditLimitCurrency ?? partner?.currencyCode ?? 'TRY',
        status: partner?.riskStatus ?? 'normal',
        reason: '',
      },
      kindOptions: Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label })),
      roleOptions: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })),
      kindLabels: KIND_LABELS,
      roleLabels: ROLE_LABELS,
      riskLabels: RISK_LABELS,
      riskBadges: RISK_BADGES,
      ...l,
      summary: partner
        ? {
            taxId: partner.taxNumber || partner.nationalId || partner.foreignTaxId || '–',
            taxOffice: partner.taxOfficeId ? (l.names.taxOffice.get(partner.taxOfficeId) ?? '') : '',
            country: l.names.country.get(partner.countryCode) ?? partner.countryCode,
            segments: l.segmentOptions.filter((s) => partner.segmentIds.includes(s.value)).map((s) => s.label).join(', '),
            group: partner.groupId ? (l.names.group.get(partner.groupId) ?? '') : '',
            salesRep: partner.salesRepUserId ? (l.names.user.get(partner.salesRepUserId) ?? '') : '',
            creditLimit: partner.creditLimit
              ? `${formatAmount(partner.creditLimit)} ${partner.creditLimitCurrency ?? ''}`.trim()
              : '',
            customerTerm: partner.paymentTermCustomerId ? (l.names.term.get(partner.paymentTermCustomerId) ?? '') : '',
            supplierTerm: partner.paymentTermSupplierId ? (l.names.term.get(partner.paymentTermSupplierId) ?? '') : '',
            invoice: invoice
              ? [invoice.line1, children?.addresses.find((a) => a.id === invoice.id)?.place].filter(Boolean).join(', ')
              : '',
            primary: primary ? [primary.name, primary.title].filter(Boolean).join(' · ') : '',
            primaryContact: primary ? primary.phone || primary.mobile || primary.email : '',
          }
        : null,
      links: {
        index: ctx.url('partners.index'),
        action: partner ? ctx.url('partners.update', { id }) : ctx.url('partners.store'),
        existing: existing ? ctx.url('partners.show', { id: existing }) : '',
        credit: partner ? ctx.url('partners.credit', { id }) : '',
        remove: partner ? ctx.url('partners.delete', { id }) : '',
        merge: partner ? ctx.url('partners.merge', { id }) : '',
        anonymize: partner ? ctx.url('partners.anonymize', { id }) : '',
        mergedInto: partner?.mergedIntoId ? ctx.url('partners.show', { id: partner.mergedIntoId }) : '',
        consents: partner ? ctx.url('partners.consents', { id }) : '',
        risk: partner ? ctx.url('partners.risk', { id }) : '',
        addresses: childLinks('addresses'),
        people: childLinks('people'),
        banks: childLinks('bank-accounts'),
      },
    },
    status
  )
}

const ROLES = ['customer', 'supplier', 'prospect']

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const role = ROLES.includes(String(ctx.query.role)) ? String(ctx.query.role) : 'customer'
  return partnerForm(ctx, { values: { kind: 'company', countryCode: 'TR', currencyCode: 'TRY', roles: [role] } }, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values: Values = { ...formValues(ctx), custom: await customInput(ctx) }
  try {
    const partner = await ctx.commands.dispatch(CreatePartner, toInput(values))
    return respond.redirect(`${ctx.url('partners.show', { id: partner.id })}?saved=1`)
  } catch (error) {
    return partnerForm(ctx, { values }, { failure: formFailure(error) }, 422)
  }
}

/** Bulunamayan kart listeye döner; başka temsilcinin carisi 403 olarak kalır (kayıt kuralı). */
export const missingAs = (error: unknown): undefined => {
  if (error instanceof AuthorizationError) throw error
  return undefined
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const partner = await ctx.queries.ask(GetPartner, { id: ctx.params.id! }).catch(missingAs)
  if (!partner) return respond.redirect(ctx.url('partners.index'))
  return partnerForm(ctx, { partner, values: { ...partner } }, saved(ctx))
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const values: Values = { ...formValues(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdatePartner, {
      ...toInput(values),
      id,
      version: Number(ctx.body.version),
      isActive: values.isActive as boolean,
    })
    return respond.redirect(`${ctx.url('partners.show', { id })}?saved=1`)
  } catch (error) {
    const failure = formFailure(error)
    const partner = await ctx.queries.ask(GetPartner, { id }).catch(missingAs)
    if (!partner) return respond.redirect(ctx.url('partners.index'))
    return partnerForm(ctx, { partner, values }, { failure }, 422)
  }
}

// --- Silme -------------------------------------------------------------------------------

/** Onay sayfası: silme geri alınamaz; belgesi olan cari için pasife alma önerilir. */
export async function confirmDelete(ctx: HttpRequestContext, failure?: FormFailure): Promise<HttpResponse> {
  const partner = await ctx.queries.ask(GetPartner, { id: ctx.params.id! }).catch(missingAs)
  if (!partner) return respond.redirect(ctx.url('partners.index'))
  return respond.view(
    'contacts::partners/delete',
    {
      partner,
      failure,
      links: {
        show: ctx.url('partners.show', { id: partner.id }),
        action: ctx.url('partners.destroy', { id: partner.id }),
      },
    },
    failure ? 422 : 200
  )
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeletePartner, { id: ctx.params.id! })
    return respond.redirect(`${ctx.url('partners.index')}?saved=deleted`)
  } catch (error) {
    return confirmDelete(ctx, formFailure(error))
  }
}
