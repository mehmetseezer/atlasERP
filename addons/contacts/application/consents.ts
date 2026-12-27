/** KVKK aydınlatma ve ticari elektronik ileti izinleri: silinmeyen kayıt, geçerli durum son satırdan okunur. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ListConsentStatus,
  ListPartnerConsents,
  ReadConsentDocument,
  RecordConsent,
  type ConsentChannelDto,
  type ConsentDto,
  type ConsentInput,
  type ConsentStateDto,
  type ConsentTypeDto,
} from '../contracts/index.ts'
import { assertWritable, loadPartner, lockPartner, partnerScope, type ContactsDeps } from './partners.ts'
import type { ConsentRow } from './rows.ts'

const READ = { permission: 'contacts.partner.read' } as const
const UPDATE = { permission: 'contacts.partner.update' } as const

export const CONSENT_TYPES = ['disclosure', 'marketing_email', 'marketing_sms', 'marketing_call'] as const
export const CONSENT_CHANNELS = ['form', 'web', 'email', 'phone', 'iys', 'other'] as const

/** En yeni önce: izin tarihi, sonra kaydın açıldığı an. */
export const newestFirst = (rows: readonly ConsentRow[]): ConsentRow[] =>
  [...rows].sort(
    (a, b) => b.granted_at.localeCompare(a.granted_at) || b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id)
  )

export function consentState(rows: readonly ConsentRow[]): ConsentStateDto {
  const sorted = newestFirst(rows.filter((r) => r.person_id === null))
  const of = (type: ConsentTypeDto) => {
    const row = sorted.find((r) => r.type === type)
    return row ? row.granted === 1 : null
  }
  return {
    disclosure: of('disclosure'),
    marketing_email: of('marketing_email'),
    marketing_sms: of('marketing_sms'),
    marketing_call: of('marketing_call'),
  }
}

export function consentQueryHandlers(deps: ContactsDeps) {
  const list: QueryHandlerRegistration<{ partnerId: string }, ConsentDto[]> = {
    query: ListPartnerConsents,
    access: READ,
    async handle(input, ctx) {
      const partner = await loadPartner(deps, ctx, String(input?.partnerId ?? ''))
      const [rows, people] = await Promise.all([
        deps.t.consents.find({ partner_id: partner.id }),
        deps.t.people.find({ partner_id: partner.id }),
      ])
      const name = new Map(people.map((p) => [p.id, p.name]))
      const seen = new Set<string>()
      return newestFirst(rows).map((r) => {
        const key = `${r.person_id ?? ''}:${r.type}`
        const current = !seen.has(key)
        seen.add(key)
        return {
          id: r.id,
          personId: r.person_id,
          personName: r.person_id ? (name.get(r.person_id) ?? __('Silinmiş kişi')) : '',
          type: r.type,
          granted: r.granted === 1,
          grantedAt: r.granted_at,
          channel: r.channel,
          note: r.note,
          documentName: r.document_file_id ? r.document_name : '',
          current,
        }
      })
    },
  }

  const status: QueryHandlerRegistration<
    { partnerIds?: readonly string[] },
    Array<{ partnerId: string; code: string; name: string; state: ConsentStateDto }>
  > = {
    query: ListConsentStatus,
    access: READ,
    async handle({ partnerIds }, ctx) {
      const visible = await partnerScope(ctx)
      const partners = (
        await deps.t.partners.select({
          where: { is_active: 1, ...(partnerIds ? { id: { in: partnerIds } } : {}) },
          orderBy: [['name', 'asc', 'text']],
        })
      ).filter(visible)
      const byPartner = new Map<string, ConsentRow[]>()
      for (const row of await deps.t.consents.select(partnerIds ? { where: { partner_id: { in: partnerIds } } } : {}))
        byPartner.set(row.partner_id, [...(byPartner.get(row.partner_id) ?? []), row])
      return partners.map((p) => ({ partnerId: p.id, code: p.code, name: p.name, state: consentState(byPartner.get(p.id) ?? []) }))
    },
  }

  const document: QueryHandlerRegistration<{ id: string }, { name: string; mime: string; data: Uint8Array }> = {
    query: ReadConsentDocument,
    access: READ,
    async handle(input, ctx) {
      const row = await deps.t.consents.findOne({ id: String(input?.id ?? '') })
      if (!row?.document_file_id) throw new NotFoundError(__('Belge bulunamadı.'))
      await loadPartner(deps, ctx, row.partner_id)
      const { file, data } = await ctx.files.read(row.document_file_id)
      return { name: file.name, mime: file.mime, data }
    },
  }
  return [list, status, document]
}

export function consentCommandHandlers(deps: ContactsDeps) {
  const record: CommandHandlerRegistration<ConsentInput, { id: string }> = {
    command: RecordConsent,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      const personId = r.text('personId', { pattern: ID })
      const type = r.text('type', { required: true }) ?? ''
      if (type && !(CONSENT_TYPES as readonly string[]).includes(type)) r.issues.push({ path: 'type', message: __('geçersiz değer') })
      const channel = r.text('channel', { required: true }) ?? ''
      if (channel && !(CONSENT_CHANNELS as readonly string[]).includes(channel))
        r.issues.push({ path: 'channel', message: __('geçersiz değer') })
      const granted = r.bool('granted')
      if (granted === undefined) r.issues.push({ path: 'granted', message: __('zorunlu') })
      else if (!granted && type === 'disclosure') r.issues.push({ path: 'granted', message: __('aydınlatma geri alınamaz') })
      const grantedAt = r.text('grantedAt', { required: true, pattern: /^\d{4}-\d{2}-\d{2}$/, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const note = r.text('note', { max: 500 })
      r.done()
      const document = (input as ConsentInput).document
      return {
        partnerId,
        ...(personId ? { personId } : {}),
        type: type as ConsentTypeDto,
        granted: granted!,
        grantedAt,
        channel: channel as ConsentChannelDto,
        ...(note ? { note } : {}),
        ...(document ? { document } : {}),
      }
    },
    async handle(input, ctx) {
      const partner = await lockPartner(deps, ctx, input.partnerId)
      assertWritable(partner)
      const r = new InputReader({})
      if (input.personId && !(await deps.t.people.findOne({ id: input.personId, partner_id: partner.id })))
        r.issues.push({ path: 'personId', message: __('carinin kişileri arasında yok') })
      if (input.grantedAt > ctx.now().toLocaleDateString('sv', { timeZone: 'Europe/Istanbul' }))
        r.issues.push({ path: 'grantedAt', message: __('ileri tarih olamaz') })
      r.done()
      const file = input.document ? await ctx.files.store(input.document) : undefined
      const row: ConsentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        partner_id: partner.id,
        person_id: input.personId ?? null,
        type: input.type,
        granted: input.granted ? 1 : 0,
        granted_at: input.grantedAt,
        channel: input.channel,
        note: input.note ?? '',
        document_file_id: file?.id ?? null,
        document_name: file?.name ?? '',
        created_by: ctx.principal?.userId ?? null,
        created_at: ctx.now().toISOString(),
      }
      await deps.t.consents.insert(row)
      ctx.audit.resource('contacts.partner', partner.id, {
        [`consent.${input.type}`]: { before: null, after: `${input.granted ? __('verildi') : __('geri alındı')} · ${input.grantedAt}` },
      })
      return { id: row.id }
    },
  }
  return [record]
}
