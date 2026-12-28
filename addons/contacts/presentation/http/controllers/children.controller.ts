/**
 * Cari kartının alt kayıtları: adres, iletişim kişisi, banka hesabı. Her biri kendi kayıt
 * sayfasında düzenlenir ve kaydedilince cari kartına dönülür.
 */
import { translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPartner,
  GetPartnerLookups,
  RemovePartnerAddress,
  RemovePartnerBankAccount,
  RemovePartnerPerson,
  SavePartnerAddress,
  SavePartnerBankAccount,
  SavePartnerPerson,
  type AddressTypeDto,
  type PartnerDetailDto,
  type PersonRoleDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, list, str, type FormFailure } from '../form-errors.ts'
import { ADDRESS_TYPE_LABELS, PERSON_ROLE_LABELS } from './partners.controller.ts'

export type ChildKind = 'addresses' | 'people' | 'bank-accounts'

type Values = Record<string, unknown>

interface KindSpec {
  readonly title: { create: string; edit: string }
  readonly view: string
  readonly find: (p: PartnerDetailDto, id: string) => Values | undefined
  readonly defaults: (p: PartnerDetailDto) => Values
  readonly values: (ctx: HttpRequestContext) => Values
  readonly options: (ctx: HttpRequestContext, values: Values) => Promise<Values>
  readonly save: (ctx: HttpRequestContext, partnerId: string, values: Values, id?: string) => Promise<unknown>
  readonly remove: (ctx: HttpRequestContext, partnerId: string, id: string) => Promise<unknown>
}

const text = (v: Values, k: string) => (typeof v[k] === 'string' && v[k] !== '' ? { [k]: v[k] as string } : {})

const SPECS: Record<ChildKind, KindSpec> = translated({
  'addresses': {
    title: { create: 'Yeni adres', edit: 'Adres' },
    view: 'contacts::partners/address',
    find: (p, id) => p.addresses.find((a) => a.id === id) as Values | undefined,
    defaults: (p) => ({
      type: p.addresses.some((a) => a.type === 'invoice') ? 'delivery' : 'invoice',
      countryCode: p.countryCode,
    }),
    values: (ctx) => ({
      type: str(ctx.body.type),
      name: str(ctx.body.name),
      line1: str(ctx.body.line1),
      line2: str(ctx.body.line2),
      cityCode: str(ctx.body.cityCode),
      districtId: str(ctx.body.districtId),
      postalCode: str(ctx.body.postalCode),
      countryCode: str(ctx.body.countryCode),
      isDefault: flag(ctx.body.isDefault),
      deliveryNotes: str(ctx.body.deliveryNotes),
    }),
    async options(ctx) {
      // Bütün ilçeler sayfaya iner; ekran yalnızca seçilen ilinkileri listeler, uyumu sunucu yine denetler.
      const { countries, cities, districts } = await ctx.queries.ask(GetPartnerLookups, {
        sets: ['countries', 'cities', 'districts'],
      })
      return {
        typeOptions: Object.entries(ADDRESS_TYPE_LABELS).map(([value, label]) => ({ value, label })),
        countryOptions: countries.map((c) => ({ value: c.code, label: c.name, sublabel: c.code })),
        cityOptions: cities.map((c) => ({ value: c.code, label: c.name, sublabel: c.plateCode })),
        districtOptions: districts.map((d) => ({ value: d.id, label: d.name, parent: d.cityCode })),
      }
    },
    save: (ctx, partnerId, v, id) =>
      ctx.commands.dispatch(SavePartnerAddress, {
        partnerId,
        ...(id ? { id } : {}),
        type: str(v.type) as AddressTypeDto,
        line1: str(v.line1),
        countryCode: str(v.countryCode),
        isDefault: v.isDefault === true,
        ...text(v, 'name'),
        ...text(v, 'line2'),
        ...text(v, 'cityCode'),
        ...text(v, 'districtId'),
        ...text(v, 'postalCode'),
        ...text(v, 'deliveryNotes'),
      }),
    remove: (ctx, partnerId, id) => ctx.commands.dispatch(RemovePartnerAddress, { partnerId, id }),
  },
  'people': {
    title: { create: 'Yeni iletişim kişisi', edit: 'İletişim kişisi' },
    view: 'contacts::partners/person',
    find: (p, id) => p.people.find((x) => x.id === id) as Values | undefined,
    defaults: () => ({ roles: [] }),
    values: (ctx) => ({
      name: str(ctx.body.name),
      title: str(ctx.body.title),
      department: str(ctx.body.department),
      email: str(ctx.body.email),
      phone: str(ctx.body.phone),
      mobile: str(ctx.body.mobile),
      isPrimary: flag(ctx.body.isPrimary),
      roles: list(ctx.body.roles),
    }),
    options: async () => ({
      roleOptions: Object.entries(PERSON_ROLE_LABELS).map(([value, label]) => ({ value, label })),
    }),
    save: (ctx, partnerId, v, id) =>
      ctx.commands.dispatch(SavePartnerPerson, {
        partnerId,
        ...(id ? { id } : {}),
        name: str(v.name),
        isPrimary: v.isPrimary === true,
        roles: (v.roles as PersonRoleDto[]) ?? [],
        ...text(v, 'title'),
        ...text(v, 'department'),
        ...text(v, 'email'),
        ...text(v, 'phone'),
        ...text(v, 'mobile'),
      }),
    remove: (ctx, partnerId, id) => ctx.commands.dispatch(RemovePartnerPerson, { partnerId, id }),
  },
  'bank-accounts': {
    title: { create: 'Yeni banka hesabı', edit: 'Banka hesabı' },
    view: 'contacts::partners/bank-account',
    find: (p, id) => {
      const b = p.bankAccounts.find((x) => x.id === id)
      return b ? { ...b, iban: b.iban.replace(/(.{4})/g, '$1 ').trim() } : undefined
    },
    defaults: (p) => ({ currencyCode: p.currencyCode ?? 'TRY' }),
    values: (ctx) => ({
      bankId: str(ctx.body.bankId),
      branchName: str(ctx.body.branchName),
      iban: str(ctx.body.iban),
      accountNo: str(ctx.body.accountNo),
      currencyCode: str(ctx.body.currencyCode),
      isDefault: flag(ctx.body.isDefault),
    }),
    async options(ctx) {
      const { banks, currencies } = await ctx.queries.ask(GetPartnerLookups, { sets: ['banks', 'currencies'] })
      return {
        bankOptions: banks.map((b) => ({ value: b.id, label: b.name, sublabel: `EFT ${b.eftCode}` })),
        currencyOptions: currencies.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })),
      }
    },
    save: (ctx, partnerId, v, id) =>
      ctx.commands.dispatch(SavePartnerBankAccount, {
        partnerId,
        ...(id ? { id } : {}),
        iban: str(v.iban),
        currencyCode: str(v.currencyCode),
        isDefault: v.isDefault === true,
        ...text(v, 'bankId'),
        ...text(v, 'branchName'),
        ...text(v, 'accountNo'),
      }),
    remove: (ctx, partnerId, id) => ctx.commands.dispatch(RemovePartnerBankAccount, { partnerId, id }),
  },
})

export function controllers(kind: ChildKind) {
  const spec = SPECS[kind]
  const partnerUrl = (ctx: HttpRequestContext, saved?: string) =>
    `${ctx.url('partners.show', { id: ctx.params.id! })}${saved ? `?saved=${saved}` : ''}`

  const loadPartner = (ctx: HttpRequestContext) =>
    ctx.queries.ask(GetPartner, { id: ctx.params.id! }).catch(() => undefined)

  async function form(
    ctx: HttpRequestContext,
    partner: PartnerDetailDto,
    data: { childId?: string; values: Values; failure?: FormFailure },
    status?: number
  ): Promise<HttpResponse> {
    const [options, canEdit] = await Promise.all([spec.options(ctx, data.values), ctx.can('contacts.partner.update')])
    const id = partner.id
    return respond.view(
      spec.view,
      {
        partner,
        values: data.values,
        failure: data.failure,
        isNew: !data.childId,
        title: data.childId ? spec.title.edit : spec.title.create,
        canEdit,
        ...options,
        links: {
          partner: ctx.url('partners.show', { id }),
          index: ctx.url('partners.index'),
          action: data.childId
            ? ctx.url(`${kind}.update`, { id, childId: data.childId })
            : ctx.url(`${kind}.store`, { id }),
          remove: data.childId ? ctx.url(`${kind}.remove`, { id, childId: data.childId }) : '',
        },
      },
      status
    )
  }

  return {
    async create(ctx: HttpRequestContext): Promise<HttpResponse> {
      const partner = await loadPartner(ctx)
      if (!partner) return respond.redirect(ctx.url('partners.index'))
      return form(ctx, partner, { values: spec.defaults(partner) })
    },
    async store(ctx: HttpRequestContext): Promise<HttpResponse> {
      const values = spec.values(ctx)
      try {
        await spec.save(ctx, ctx.params.id!, values)
        return respond.redirect(partnerUrl(ctx, 'child'))
      } catch (error) {
        const failure = formFailure(error)
        const partner = await loadPartner(ctx)
        if (!partner) return respond.redirect(ctx.url('partners.index'))
        return form(ctx, partner, { values, failure }, 422)
      }
    },
    async show(ctx: HttpRequestContext): Promise<HttpResponse> {
      const partner = await loadPartner(ctx)
      const values = partner ? spec.find(partner, ctx.params.childId!) : undefined
      if (!partner || !values) return respond.redirect(partner ? partnerUrl(ctx) : ctx.url('partners.index'))
      return form(ctx, partner, { childId: ctx.params.childId!, values })
    },
    async update(ctx: HttpRequestContext): Promise<HttpResponse> {
      const values = spec.values(ctx)
      try {
        await spec.save(ctx, ctx.params.id!, values, ctx.params.childId!)
        return respond.redirect(partnerUrl(ctx, 'child'))
      } catch (error) {
        const failure = formFailure(error)
        const partner = await loadPartner(ctx)
        if (!partner) return respond.redirect(ctx.url('partners.index'))
        return form(ctx, partner, { childId: ctx.params.childId!, values, failure }, 422)
      }
    },
    async remove(ctx: HttpRequestContext): Promise<HttpResponse> {
      try {
        await spec.remove(ctx, ctx.params.id!, ctx.params.childId!)
      } catch (error) {
        formFailure(error)
      }
      return respond.redirect(partnerUrl(ctx, 'removed'))
    },
  }
}
