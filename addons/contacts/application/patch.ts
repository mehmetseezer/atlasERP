/** Toplu güncellemenin tek kayıtlık komutu: grup, temsilci, ödeme koşulu ve segment; öteki alanlara dokunmaz. */
import { __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration } from '@atlas/sdk'
import { PartnerUpdatedV1, PatchPartner, type PartnerChanges } from '../contracts/index.ts'
import { assertWritable, changedFields, lockPartner, setPartnerSegments, type ContactsDeps } from './partners.ts'

const FIELDS = {
  groupId: 'group_id',
  salesRepUserId: 'sales_rep_user_id',
  paymentTermCustomerId: 'payment_term_customer_id',
  paymentTermSupplierId: 'payment_term_supplier_id',
} as const
type Field = keyof typeof FIELDS

export function patchCommandHandlers(deps: ContactsDeps) {
  const patch: CommandHandlerRegistration<{ id: string; version: number; changes: PartnerChanges }, { version: number }> = {
    command: PatchPartner,
    access: { permission: 'contacts.partner.update' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const raw = ((input as { changes?: unknown } | null)?.changes ?? {}) as Record<string, unknown>
      const c = new InputReader(raw)
      const changes: Record<string, string | null> = {}
      for (const key of Object.keys(FIELDS)) {
        if (raw[key] === undefined) continue
        changes[key] = raw[key] === null ? null : (c.text(key, { required: true, pattern: ID }) ?? null)
      }
      for (const key of ['addSegmentId', 'removeSegmentId']) {
        const value = c.text(key, { pattern: ID })
        if (value) changes[key] = value
      }
      r.issues.push(...c.issues)
      if (!Object.keys(changes).length) r.issues.push({ path: 'changes', message: __('değişecek bir alan seçin') })
      r.done()
      return { id, version, changes: changes as PartnerChanges }
    },
    async handle({ id, version, changes }, ctx) {
      const before = await lockPartner(deps, ctx, id)
      assertWritable(before)
      const r = new InputReader({})
      const missing = (path: string) => r.issues.push({ path, message: __('listede yok') })
      if (changes.groupId && !(await deps.t.groups.findOne({ id: changes.groupId }))) missing('groupId')
      if (changes.salesRepUserId && !(await deps.refs.user(changes.salesRepUserId))) missing('salesRepUserId')
      for (const key of ['paymentTermCustomerId', 'paymentTermSupplierId'] as const)
        if (changes[key] && !(await deps.refs.paymentTerm(changes[key]))) missing(key)
      r.done()
      const columns = Object.fromEntries(
        (Object.keys(FIELDS) as Field[]).filter((k) => changes[k] !== undefined).map((k) => [FIELDS[k], changes[k]!])
      )
      const { names, diff } = changedFields(before, columns)
      if (changes.addSegmentId || changes.removeSegmentId) {
        const own = (await deps.t.partnerSegments.find({ partner_id: id })).map((s) => s.segment_id)
        const next = [...new Set([...own, ...(changes.addSegmentId ? [changes.addSegmentId] : [])])].filter(
          (s) => s !== changes.removeSegmentId
        )
        const segments = await setPartnerSegments(deps, ctx, id, next)
        if (segments) {
          names.push('segmentIds')
          diff.segments = segments
        }
      }
      const next = await deps.t.partners.updateVersioned({ id }, version, { ...columns, updated_at: ctx.now().toISOString() })
      ctx.audit.resource('contacts.partner', id, diff)
      if (names.length) ctx.publish(PartnerUpdatedV1, { partnerId: id, changed: names }, { aggregateId: id })
      return { version: next }
    },
  }
  return [patch]
}
