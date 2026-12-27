/**
 * Cari yaşam döngüsü: mükerrer birleştirme (iş kuralı 7, kabul kriteri 4) ve KVKK anonimleştirme
 * (iş kuralı 9, kabul kriteri 6).
 */
import { AuthorizationError, ValidationError, __ } from '@atlas/kernel'
import type { CommandHandlerRegistration } from '@atlas/sdk'
import {
  AnonymizePartner,
  MergePartners,
  PartnerAnonymizedV1,
  PartnerMergeCheck,
  PartnersMergedV1,
  type PartnerDto,
} from '../contracts/index.ts'
import { ID, InputReader } from '@atlas/sdk'
import { lockPartner, toPartner, type ContactsDeps } from './partners.ts'

const MERGE = { permission: 'contacts.partner.merge' } as const
const ANONYMIZE = { permission: 'contacts.partner.anonymize' } as const

/** Kimlik numarasının yalnızca son iki hanesi kalır: yasal saklama için maskeli (iş kuralı 9). */
export function maskIdentity(value: string): string {
  if (!value) return ''
  return value.length <= 2 ? '*'.repeat(value.length) : `${'*'.repeat(value.length - 2)}${value.slice(-2)}`
}

export const anonymousName = (code: string) => __('Anonim kişi #{code}', { code })

export function lifecycleCommandHandlers(deps: ContactsDeps) {
  const merge: CommandHandlerRegistration<{ keepId: string; mergeId: string; reason?: string }, PartnerDto> = {
    command: MergePartners,
    access: MERGE,
    validate(input) {
      const r = new InputReader(input)
      const keepId = r.text('keepId', { required: true, pattern: ID }) ?? ''
      const mergeId = r.text('mergeId', { required: true, pattern: ID }) ?? ''
      const reason = r.text('reason', { max: 500 }) ?? ''
      if (keepId && keepId === mergeId) r.issues.push({ path: 'keepId', message: __('kart kendisiyle birleştirilemez') })
      r.done()
      return { keepId, mergeId, ...(reason ? { reason } : {}) }
    },
    async handle(input, ctx) {
      const actor = ctx.principal?.userId
      if (!actor && ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Oturum gerekli.'))
      const keep = await lockPartner(deps, ctx, input.keepId)
      const loser = await lockPartner(deps, ctx, input.mergeId)
      if (keep.is_active !== 1)
        throw new ValidationError(__('Kalacak kart pasif; etkin bir karta birleştirin.'), [
          { path: 'keepId', message: __('pasif') },
        ])
      if (loser.is_active !== 1 || loser.merged_into_id)
        throw new ValidationError(__('Birleşecek kart zaten pasif ya da birleştirilmiş.'), [
          { path: 'mergeId', message: __('pasif') },
        ])
      if (keep.anonymized_at || loser.anonymized_at)
        throw new ValidationError(__('Anonimleştirilmiş kart birleştirilemez.'), [])
      // Açık belge tutan modüller (sales, purchase, finance...) burada "hayır" der.
      await ctx.extensions.require(PartnerMergeCheck, { partnerId: loser.id, intoPartnerId: keep.id })
      const now = ctx.now().toISOString()
      await deps.t.mergeLog.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        kept_partner_id: keep.id,
        merged_partner_id: loser.id,
        merged_by: actor ?? 'system',
        merged_at: now,
        snapshot: JSON.stringify({
          code: loser.code,
          name: loser.name,
          taxNumber: loser.tax_number,
          nationalId: loser.national_id,
          reason: input.reason ?? '',
        }),
      })
      const patch = { is_active: 0, merged_into_id: keep.id, updated_at: now }
      await deps.t.partners.updateVersioned({ id: loser.id }, loser.version, patch)
      ctx.publish(PartnersMergedV1, { keptPartnerId: keep.id, mergedPartnerId: loser.id }, { aggregateId: loser.id })
      ctx.audit.resource('contacts.partner', loser.id, {
        is_active: { before: 1, after: 0 },
        merged_into_id: { before: null, after: keep.id },
      })
      return toPartner(keep)
    },
  }

  const anonymize: CommandHandlerRegistration<{ id: string; reason: string }, PartnerDto> = {
    command: AnonymizePartner,
    access: ANONYMIZE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const reason = r.text('reason', { required: true, max: 500 }) ?? ''
      r.done()
      return { id, reason }
    },
    async handle(input, ctx) {
      const row = await lockPartner(deps, ctx, input.id)
      if (row.kind !== 'person')
        throw new ValidationError(__('Anonimleştirme yalnızca gerçek kişi kartında yapılır.'), [
          { path: 'id', message: __('tüzel kişi') },
        ])
      if (row.anonymized_at) throw new ValidationError(__('Kart zaten anonimleştirilmiş.'), [])
      const now = ctx.now().toISOString()
      const patch = {
        name: anonymousName(row.code),
        short_name: '',
        national_id: maskIdentity(row.national_id),
        tax_number: maskIdentity(row.tax_number),
        foreign_tax_id: maskIdentity(row.foreign_tax_id),
        email: '',
        phone: '',
        website: '',
        notes: '',
        is_active: 0,
        anonymized_at: now,
        updated_at: now,
      }
      const version = await deps.t.partners.updateVersioned({ id: row.id }, row.version, patch)
      for (const a of await deps.t.addresses.find({ partner_id: row.id }))
        await deps.t.addresses.update(
          { id: a.id },
          { name: '', line1: '-', line2: '', postal_code: '', delivery_notes: '', updated_at: now }
        )
      for (const p of await deps.t.people.find({ partner_id: row.id }))
        await deps.t.people.update(
          { id: p.id },
          { name: 'Anonim kişi', title: '', department: '', email: '', phone: '', mobile: '', updated_at: now }
        )
      for (const b of await deps.t.bankAccounts.find({ partner_id: row.id }))
        await deps.t.bankAccounts.delete({ id: b.id })
      // İzin kaydının kendisi (tür, tarih, durum) kalır; kişiyi gösterebilen not ve belge kalmaz.
      for (const c of await deps.t.consents.find({ partner_id: row.id })) {
        if (c.document_file_id) await ctx.files.hide(c.document_file_id)
        await deps.t.consents.update({ id: c.id }, { note: '', document_file_id: null, document_name: '' })
      }
      ctx.publish(PartnerAnonymizedV1, { partnerId: row.id }, { aggregateId: row.id })
      // Audit eski kişisel veriyi yazmaz; yalnızca işlemin yapıldığını ve gerekçesini kaydeder.
      ctx.audit.resource('contacts.partner', row.id, {
        anonymized_at: { before: null, after: now },
        reason: { before: null, after: input.reason },
      })
      return toPartner({ ...row, ...patch, version })
    },
  }

  return [merge, anonymize] as const
}
