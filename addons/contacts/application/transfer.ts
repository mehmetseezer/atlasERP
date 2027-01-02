/**
 * Cari içe ve dışa aktarma (Modül Kitapçığı contacts, kabul kriteri 5). Sütunlar iki yönde
 * aynıdır; dosya biçimi (CSV, Excel) sunum katmanındadır. İçe aktarma ya hep ya hiç çalışır:
 * bir satır bile hatalıysa hiçbir kayıt yazılmaz ve hatalar satır numarasıyla döner.
 */
import { ValidationError, __, translated, sourceText, spellings } from '@atlas/kernel'
import { InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ExportPartners,
  ImportPartners,
  type PartnerExportDto,
  PartnerCreatedV1,
  PartnerUpdatedV1,
  type PartnerImportResultDto,
  type PartnerImportRow,
  type PartnerInput,
  type PartnerRoleDto,
} from '../contracts/index.ts'
import { PARTNER_ROLES, isProspectOnly, taxIdentityIssues } from '../domain/partner.ts'
import {
  PARTNER_SEQUENCE,
  changedFields,
  partnerColumns,
  partnerScope,
  readPartner,
  requiredContactIssues,
  rolesOf,
  type ContactsDeps,
} from './partners.ts'
import type { GroupRow, PartnerRow } from './rows.ts'
import { loadSettings } from './settings.ts'

export const MAX_IMPORT_ROWS = 1000

/** Dosya sütunları: başlıkta ekran dilindeki ad, Türkçe ad ya da anahtar kabul edilir. */
export const PARTNER_COLUMNS = [
  { key: 'code', label: sourceText('Kod') },
  { key: 'kind', label: sourceText('Tür') },
  { key: 'name', label: sourceText('Unvan') },
  { key: 'short_name', label: sourceText('Kısa ad') },
  { key: 'roles', label: sourceText('Roller') },
  { key: 'country', label: sourceText('Ülke') },
  { key: 'tax_number', label: sourceText('VKN') },
  { key: 'national_id', label: sourceText('TCKN') },
  { key: 'tax_office', label: sourceText('Vergi dairesi kodu') },
  { key: 'foreign_tax_id', label: sourceText('Yabancı vergi no') },
  { key: 'group', label: sourceText('Grup kodu') },
  { key: 'currency', label: sourceText('Para birimi') },
  { key: 'email', label: sourceText('E-posta') },
  { key: 'phone', label: sourceText('Telefon') },
  { key: 'website', label: sourceText('Web sitesi') },
  { key: 'notes', label: sourceText('Notlar') },
  { key: 'active', label: sourceText('Etkin') },
] as const
export type PartnerColumnKey = (typeof PARTNER_COLUMNS)[number]['key']

const KIND_TEXT: Record<string, 'company' | 'person'> = {
  'company': 'company',
  'tüzel kişi': 'company',
  'tüzel': 'company',
  'person': 'person',
  'gerçek kişi': 'person',
  'gerçek': 'person',
  'legal entity': 'company',
  'natural person': 'person',
}
const ROLE_TEXT: Record<string, PartnerRoleDto> = {
  'customer': 'customer',
  'müşteri': 'customer',
  'supplier': 'supplier',
  'tedarikçi': 'supplier',
  'prospect': 'prospect',
  'potansiyel': 'prospect',
  'potansiyel müşteri': 'prospect',
}
const ROLE_LABEL: Record<PartnerRoleDto, string> = translated({
  customer: 'Müşteri',
  supplier: 'Tedarikçi',
  prospect: 'Potansiyel',
})
const YES = new Set(['', 'evet', 'e', '1', 'true', 'yes', 'y', 'etkin', 'active'])
const NO = new Set(['hayır', 'h', '0', 'false', 'no', 'n', 'pasif', 'inactive'])

/** Başlıktaki adı sütun anahtarına çevirir (büyük/küçük harf ve baştaki/sondaki boşluk önemsiz). */
export function columnKey(header: string): PartnerColumnKey | undefined {
  const h = header.trim().toLocaleLowerCase('tr')
  return PARTNER_COLUMNS.find((c) => c.key === h || spellings(c.label).includes(h))?.key
}

export interface ExportLookups {
  readonly groupCode: (id: string | null) => string
  readonly taxOfficeCode: (id: string | null) => string
}

export function toExportRow(r: PartnerRow, l: ExportLookups): Record<PartnerColumnKey, string> {
  return {
    code: r.code,
    kind: r.kind === 'person' ? __('Gerçek kişi') : __('Tüzel kişi'),
    name: r.name,
    short_name: r.short_name,
    roles: rolesOf(r)
      .map((x) => ROLE_LABEL[x])
      .join(', '),
    country: r.country_code,
    tax_number: r.tax_number,
    national_id: r.national_id,
    tax_office: l.taxOfficeCode(r.tax_office_id),
    foreign_tax_id: r.foreign_tax_id,
    group: l.groupCode(r.group_id),
    currency: r.currency_code ?? '',
    email: r.email,
    phone: r.phone,
    website: r.website,
    notes: r.notes,
    active: r.is_active === 1 ? __('Evet') : __('Hayır'),
  }
}

type Issue = PartnerImportResultDto['errors'][number]

/** Excel formül koruması için dışa aktarmada eklenen `'` öneki geri alınır. */
const unprotect = (v: string) => (/^'[=+\-@]/.test(v) ? v.slice(1) : v)

export function transferQueryHandlers(deps: ContactsDeps) {
  const exportPartners: QueryHandlerRegistration<
    { role?: PartnerRoleDto; includeInactive?: boolean },
    PartnerExportDto
  > = {
    query: ExportPartners,
    access: { permission: 'contacts.partner.export' },
    validate(input) {
      const r = new InputReader(input)
      const role = r.text('role')
      if (role && !PARTNER_ROLES.includes(role as PartnerRoleDto)) r.issues.push({ path: 'role', message: __('geçersiz') })
      const includeInactive = r.bool('includeInactive')
      r.done()
      return { ...(role ? { role: role as PartnerRoleDto } : {}), ...(includeInactive ? { includeInactive } : {}) }
    },
    async handle(input, ctx) {
      const visible = await partnerScope(ctx)
      const [rows, groups, offices] = await Promise.all([
        deps.t.partners.find({}, { orderBy: [['code', 'asc']] }),
        deps.t.groups.find({}),
        deps.refs.lists.taxOffices(),
      ])
      const group = new Map(groups.map((g) => [g.id, g.code]))
      const office = new Map(offices.map((o) => [o.id, o.code]))
      const lookups: ExportLookups = {
        groupCode: (id) => (id ? (group.get(id) ?? '') : ''),
        taxOfficeCode: (id) => (id ? (office.get(id) ?? '') : ''),
      }
      return {
        columns: PARTNER_COLUMNS.map((c) => ({ key: c.key, label: __(c.label) })),
        rows: rows
          .filter(
            (p) =>
              visible(p) &&
              (input.includeInactive || p.is_active === 1) &&
              (!input.role || rolesOf(p).includes(input.role))
          )
          .map((p) => toExportRow(p, lookups)),
      }
    },
  }
  return [exportPartners]
}

export function transferCommandHandlers(deps: ContactsDeps) {
  const importPartners: CommandHandlerRegistration<
    { rows: readonly PartnerImportRow[]; dryRun?: boolean },
    PartnerImportResultDto
  > = {
    command: ImportPartners,
    access: { permission: 'contacts.partner.import' },
    validate(input) {
      const v = (input ?? {}) as { rows?: unknown; dryRun?: unknown }
      if (!Array.isArray(v.rows) || v.rows.some((r) => typeof r !== 'object' || r === null))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'rows', message: __('satır listesi olmalı') }])
      if (v.rows.length === 0) throw new ValidationError(__('Dosyada aktarılacak satır yok.'))
      if (v.rows.length > MAX_IMPORT_ROWS)
        throw new ValidationError(__('Bir dosyada en çok {MAX_IMPORT_ROWS} satır aktarılabilir ({count}).', { MAX_IMPORT_ROWS, count: v.rows.length }))
      return { rows: v.rows as PartnerImportRow[], ...(v.dryRun === true ? { dryRun: true } : {}) }
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const visible = await partnerScope(ctx)
      const l = deps.refs.lists
      const settings = await loadSettings(deps)
      const [countries, taxOffices, currencies, groups, existing] = await Promise.all([
        l.countries(),
        l.taxOffices(),
        l.currencies(),
        deps.t.groups.find({}),
        deps.t.partners.find({}),
      ])
      const countrySet = new Set(countries.map((c) => c.code))
      const officeByCode = new Map(taxOffices.map((o) => [o.code, o.id]))
      const currencySet = new Set(currencies.map((c) => c.code))
      const groupByCode = new Map(groups.map((g: GroupRow) => [g.code.toUpperCase(), g.id]))
      const byCode = new Map(existing.map((p) => [p.code, p]))

      const errors: Issue[] = []
      const headers = new Set(input.rows.flatMap((r) => Object.keys(r)))
      const unknown = [...headers].filter((h) => h.trim() !== '' && !columnKey(h))
      if (unknown.length > 0)
        errors.push({ row: 1, field: __('başlık'), message: __('tanınmayan sütun: {unknown}', { unknown: unknown.join(', ') }) })
      if (![...headers].some((h) => columnKey(h) === 'name'))
        errors.push({ row: 1, field: __('başlık'), message: __('"Unvan" sütunu yok') })
      const rows = input.rows.map((raw) => {
        const out: Partial<Record<PartnerColumnKey, string>> = {}
        for (const [h, v] of Object.entries(raw)) {
          const key = columnKey(h)
          if (key) out[key] = unprotect(String(v ?? '').trim())
        }
        return out
      })
      const planned: Array<{ input: PartnerInput; target?: PartnerRow }> = []
      const fileCodes = new Map<string, number>()
      const fileIds = new Map<string, number>()
      const activeIdentity = new Map<string, PartnerRow>()
      for (const p of existing) {
        if (p.is_active !== 1) continue
        if (p.tax_number) activeIdentity.set(`vkn:${p.tax_number}`, p)
        if (p.national_id) activeIdentity.set(`tckn:${p.national_id}`, p)
      }

      rows.forEach((raw, index) => {
        const rowNo = index + 2 // 1. satır başlık
        const cell = (k: PartnerColumnKey) => String(raw[k] ?? '').trim()
        const issue = (field: string, message: string) => errors.push({ row: rowNo, field, message })
        const kind = KIND_TEXT[cell('kind').toLocaleLowerCase('tr')] ?? (cell('kind') ? undefined : 'company')
        if (!kind) issue('kind', __('"Tüzel kişi" ya da "Gerçek kişi" olmalı'))
        const roles: PartnerRoleDto[] = []
        for (const part of cell('roles').split(/[,;]/)) {
          const t = part.trim().toLocaleLowerCase('tr')
          if (!t) continue
          const role = ROLE_TEXT[t]
          if (role) roles.push(role)
          else issue('roles', __('tanınmayan rol "{part}"', { part: part.trim() }))
        }
        const activeText = cell('active').toLocaleLowerCase('tr')
        if (!YES.has(activeText) && !NO.has(activeText)) issue('active', __('"Evet" ya da "Hayır" olmalı'))
        const officeCode = cell('tax_office')
        const officeId = officeCode ? officeByCode.get(officeCode) : undefined
        if (officeCode && !officeId) issue('tax_office', __('vergi dairesi kodu bulunamadı ({officeCode})', { officeCode }))
        const groupCode = cell('group').toUpperCase()
        const groupId = groupCode ? groupByCode.get(groupCode) : undefined
        if (groupCode && !groupId) issue('group', __('cari grubu bulunamadı ({groupCode})', { groupCode }))

        const reader = new InputReader({
          code: cell('code'),
          kind: kind ?? 'company',
          name: cell('name'),
          shortName: cell('short_name'),
          countryCode: (cell('country') || 'TR').toUpperCase(),
          taxNumber: cell('tax_number'),
          nationalId: cell('national_id'),
          taxOfficeId: officeId ?? '',
          foreignTaxId: cell('foreign_tax_id'),
          roles: [...new Set(roles)],
          groupId: groupId ?? '',
          currencyCode: cell('currency').toUpperCase(),
          email: cell('email'),
          phone: cell('phone'),
          website: cell('website'),
          notes: cell('notes'),
          isActive: !NO.has(activeText),
        })
        const value = readPartner(reader)
        for (const i of reader.issues) issue(fieldKey(i.path), i.message)
        if (reader.issues.length > 0) return

        for (const i of taxIdentityIssues({
          kind: value.kind,
          countryCode: value.countryCode,
          taxNumber: value.taxNumber ?? '',
          nationalId: value.nationalId ?? '',
          taxOfficeId: value.taxOfficeId ?? '',
          foreignTaxId: value.foreignTaxId ?? '',
          prospectOnly: isProspectOnly(value.roles),
        }))
          issue(fieldKey(i.path), i.message)
        for (const i of requiredContactIssues(settings, value)) issue(fieldKey(i.path), i.message)
        if (!countrySet.has(value.countryCode)) issue('country', __('ülke kodu bulunamadı ({countryCode})', { countryCode: value.countryCode }))
        if (value.currencyCode && !currencySet.has(value.currencyCode))
          issue('currency', __('para birimi bulunamadı ({currencyCode})', { currencyCode: value.currencyCode }))

        const target = value.code ? byCode.get(value.code) : undefined
        if (target && !visible(target)) issue('code', __('bu cari başka bir satış temsilcisine ait'))
        if (value.code) {
          const prev = fileCodes.get(value.code)
          if (prev) issue('code', __('kod dosyada tekrar ediyor (satır {prev})', { prev }))
          else fileCodes.set(value.code, rowNo)
        }
        if (value.isActive !== false) {
          for (const [label, key, field] of [
            ['VKN', value.taxNumber ? `vkn:${value.taxNumber}` : '', 'tax_number'],
            ['TCKN', value.nationalId ? `tckn:${value.nationalId}` : '', 'national_id'],
          ] as const) {
            if (!key) continue
            const prev = fileIds.get(key)
            if (prev) issue(field, __('{label} dosyada tekrar ediyor (satır {prev})', { label, prev }))
            else fileIds.set(key, rowNo)
            const same = activeIdentity.get(key)
            if (same && same.id !== target?.id)
              issue(field, `bu ${label} ile etkin bir cari var: ${same.code} · ${same.name}`)
          }
        }
        planned.push({ input: value, ...(target ? { target } : {}) })
      })

      const now = ctx.now().toISOString()
      const patchFor = (target: PartnerRow, value: PartnerInput) => ({
        ...partnerColumns(value),
        sales_rep_user_id: target.sales_rep_user_id,
        is_active: value.isActive === false ? 0 : 1,
        updated_at: now,
      })
      const changes = new Map(
        planned.filter((p) => p.target).map((p) => [p, changedFields(p.target!, patchFor(p.target!, p.input)).names])
      )
      const created = planned.filter((p) => !p.target).length
      const updated = [...changes.values()].filter((names) => names.length > 0).length
      const unchanged = changes.size - updated
      const label = (f: string) => __(PARTNER_COLUMNS.find((c) => c.key === f)?.label ?? f)
      if (errors.length > 0)
        return { created: 0, updated: 0, unchanged: 0, errors: errors.map((e) => ({ ...e, field: label(e.field) })) }
      if (input.dryRun) return { created, updated, unchanged, errors }

      for (const p of planned) {
        if (p.target) {
          const names = changes.get(p)!
          if (names.length === 0) continue
          const patch = patchFor(p.target, p.input)
          await deps.t.partners.update({ id: p.target.id }, { ...patch, version: p.target.version + 1 })
          ctx.publish(PartnerUpdatedV1, { partnerId: p.target.id, changed: names }, { aggregateId: p.target.id })
          continue
        }
        const code = p.input.code ?? (await ctx.sequences.next(PARTNER_SEQUENCE.code))
        const row: PartnerRow = {
          id: ctx.newId(),
          company_id: companyId,
          code,
          ...partnerColumns(p.input),
          sales_rep_user_id: null,
          credit_limit: p.input.roles.includes('customer') ? settings.default_credit_limit : null,
          credit_limit_currency: p.input.roles.includes('customer') ? settings.default_credit_currency : null,
          risk_status: 'normal',
          blocked_reason: '',
          is_active: p.input.isActive === false ? 0 : 1,
          version: 1,
          created_at: now,
          updated_at: now,
        }
        await deps.t.partners.insert(row)
        ctx.publish(
          PartnerCreatedV1,
          { partnerId: row.id, code, name: row.name, roles: rolesOf(row) },
          { aggregateId: row.id }
        )
      }
      ctx.audit.resource('contacts.partner-import', `${created}+${updated}`)
      return { created, updated, unchanged, errors: [] }
    },
  }
  return [importPartners]
}

const FIELD_KEYS: Record<string, string> = {
  shortName: 'short_name',
  countryCode: 'country',
  taxNumber: 'tax_number',
  nationalId: 'national_id',
  taxOfficeId: 'tax_office',
  foreignTaxId: 'foreign_tax_id',
  groupId: 'group',
  currencyCode: 'currency',
  isActive: 'active',
}
const fieldKey = (path: string) => FIELD_KEYS[path] ?? path
