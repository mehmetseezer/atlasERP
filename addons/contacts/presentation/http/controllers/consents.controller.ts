/** KVKK aydınlatma ve ticari ileti izinleri: durum listesi, karttaki kayıt ve kanıt belgesi. */
import { translated } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPartner,
  ListConsentStatus,
  ReadConsentDocument,
  RecordConsent,
  type ConsentChannelDto,
  type ConsentInput,
  type ConsentTypeDto,
} from '../../../contracts/index.ts'
import { CONSENT_LABELS, CONSENT_TYPES, consentBadge } from '../consent-labels.ts'
import { formFailure, str } from '../form-errors.ts'
import { missingAs, partnerForm } from './partners.controller.ts'

const FIELDS = translated([
  { value: 'name', label: 'Unvan' },
  { value: 'code', label: 'Kod' },
])
const STATES = translated([
  { value: 'yes', label: 'izni olanlar', match: (s: boolean | null) => s === true },
  { value: 'no', label: 'izni olmayanlar', match: (s: boolean | null) => s !== true },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const type = CONSENT_TYPES.find((t) => t === ctx.query.type)
  const state = STATES.find((s) => s.value === ctx.query.state)
  const rows = (await ctx.queries.ask(ListConsentStatus, {}))
    .filter((r) => !type || !state || state.match(r.state[type]))
    .map((r) => ({ ...r, badges: CONSENT_TYPES.map((t) => consentBadge(t, r.state[t])), href: ctx.url('partners.show', { id: r.partnerId }) }))
  const here = ctx.url('consents.index')
  return respond.view('contacts::consents/index', {
    ...gridPage(ctx.query, rows, FIELDS),
    labels: CONSENT_TYPES.map((t) => CONSENT_LABELS[t]),
    active: type && state ? `${CONSENT_LABELS[type]}: ${state.label}` : '',
    filters: CONSENT_TYPES.map((t) => ({
      label: CONSENT_LABELS[t],
      links: STATES.map((s) => ({ label: s.label, href: `${here}?type=${t}&state=${s.value}` })),
    })),
    links: { all: here },
  })
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const b = ctx.body
  const values = {
    type: str(b.type),
    granted: str(b.granted) || 'true',
    grantedAt: str(b.grantedAt),
    channel: str(b.channel),
    personId: str(b.personId),
    note: str(b.note),
  }
  const file = ctx.files.document
  try {
    await ctx.commands.dispatch(RecordConsent, {
      partnerId: id,
      type: values.type as ConsentTypeDto,
      granted: values.granted === 'true',
      grantedAt: values.grantedAt,
      channel: values.channel as ConsentChannelDto,
      ...(values.personId ? { personId: values.personId } : {}),
      ...(values.note ? { note: values.note } : {}),
      ...(file && file.size > 0 ? { document: { name: file.name, data: file.bytes } } : {}),
    } satisfies ConsentInput)
    return respond.redirect(`${ctx.url('partners.show', { id })}?saved=consent#consents`)
  } catch (error) {
    const failure = formFailure(error)
    const partner = await ctx.queries.ask(GetPartner, { id }).catch(missingAs)
    if (!partner) return respond.redirect(ctx.url('partners.index'))
    return partnerForm(ctx, { partner, values: { ...partner } }, { consentFailure: failure, consentValues: values }, 422)
  }
}

export async function document(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { name, mime, data } = await ctx.queries.ask(ReadConsentDocument, { id: ctx.params.id! })
  return { kind: 'download', filename: name, contentType: mime, body: data }
}
