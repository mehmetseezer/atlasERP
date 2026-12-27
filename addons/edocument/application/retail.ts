/**
 * Perakende e-Arşiv (Modül Kitapçığı edocument, "Sözleşmeler"; ADR-0033): kasadaki satış finans faturası beklemeden
 * belgelenir. Belge bundan sonra diğerleriyle aynı yaşam döngüsünden geçer.
 */
import { ConflictError, DomainError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration } from '@atlas/sdk'
import {
  CancelRetailEArchive,
  IssueRetailEArchive,
  type DocumentSourceDto,
  type EDocumentDto,
  type RetailBuyerInput,
  type RetailEArchiveInput,
  type RetailLineInput,
} from '../contracts/index.ts'
import { ANONYMOUS_TCKN, cancelBlocker, isActiveOn } from '../domain/document.ts'
import { contentIssues, partyIssues } from '../domain/ubl.ts'
import { CANCEL_DAYS_PARAMETER, DATE, today, validator, type EDocumentDeps } from './deps.ts'
import type { DocumentLifecycle } from './documents.ts'
import { receiverParty } from './plan.ts'
import { RATE, retailInvoice, retailReceiver, toRatio } from './retail-source.ts'
import { loadSettings } from './settings.ts'

const ISSUE = { permission: 'edocument.retail.issue' } as const
const AMOUNT = /^\d{1,13}(\.\d{1,4})?$/

function readSource(r: InputReader): DocumentSourceDto {
  const s = r.nested('source')
  const out = {
    module: s.text('module', { required: true, pattern: /^[a-z][a-z0-9-]{1,40}$/ }) ?? '',
    type: s.text('type', { required: true, pattern: /^[a-z][a-z0-9.-]{1,60}$/ }) ?? '',
    id: s.text('id', { required: true, pattern: ID }) ?? '',
  }
  r.absorb('source', s)
  if (out.module === 'finance') r.issues.push({ path: 'source.module', message: __('finans faturası kendi kesinleştirmesinde belgelenir') })
  return out
}

function readBuyer(r: InputReader): RetailBuyerInput {
  const b = r.nested('buyer')
  const taxOffice = b.text('taxOffice', { max: 100 })
  const email = b.text('email', { max: 200 })
  const out = {
    taxId: b.text('taxId', { required: true, pattern: /^\d{10,11}$/, patternMessage: __('VKN (10 hane) ya da TCKN (11 hane)') }) ?? '',
    name: b.text('name', { required: true, max: 200 }) ?? '',
    street: b.text('street', { required: true, max: 500 }) ?? '',
    district: b.text('district', { required: true, max: 100 }) ?? '',
    city: b.text('city', { required: true, max: 100 }) ?? '',
    ...(taxOffice ? { taxOffice } : {}),
    ...(email ? { email } : {}),
  }
  r.absorb('buyer', b)
  return out
}

function readLines(r: InputReader, raw: unknown): RetailLineInput[] {
  if (!Array.isArray(raw) || !raw.length) {
    r.issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
    return []
  }
  return raw.map((x, i) => {
    const l = new InputReader(x ?? {})
    const amount = (path: string, required = true) => l.text(path, { required, pattern: AMOUNT, patternMessage: __('sayı olmalı') }) ?? ''
    const discountRate = amount('discountRate', false)
    const discount = amount('discount', false)
    const out = {
      code: l.text('code', { max: 60 }) ?? '',
      name: l.text('name', { required: true, max: 300 }) ?? '',
      qty: amount('qty'),
      uomCode: l.text('uomCode', { required: true, pattern: /^[A-Z0-9]{1,3}$/ }) ?? '',
      unitPrice: amount('unitPrice'),
      net: amount('net'),
      taxRate: l.text('taxRate', { required: true, pattern: RATE }) ?? '',
      taxAmount: amount('taxAmount'),
      ...(discountRate ? { discountRate } : {}),
      ...(discount ? { discount } : {}),
    }
    for (const issue of l.issues) r.issues.push({ path: `lines.${i}.${issue.path}`, message: issue.message })
    return out
  })
}

export function retailHandlers(deps: EDocumentDeps, documents: DocumentLifecycle) {
  const issue: CommandHandlerRegistration<RetailEArchiveInput, EDocumentDto> = {
    command: IssueRetailEArchive,
    access: ISSUE,
    validate: validator((r, input) => {
      const given = (input ?? {}) as { buyer?: unknown; lines?: unknown }
      const notes = r.text('notes', { max: 1000 })
      return {
        source: readSource(r),
        partnerId: r.text('partnerId', { required: true, pattern: ID }) ?? '',
        issueDate: r.text('issueDate', { required: true, pattern: DATE }) ?? '',
        ...(given.buyer ? { buyer: readBuyer(r) } : {}),
        lines: readLines(r, given.lines),
        ...(notes ? { notes } : {}),
      }
    }),
    async handle(input, ctx) {
      const existing = await documents.bySource(input.source)
      if (existing) return documents.dto(existing)
      const s = await loadSettings(deps)
      if (!isActiveOn(s.earsivSince, input.issueDate))
        throw new DomainError(__('e-Arşiv kullanımı açık değil; e-Belge · Kurulum · Ayarlar ekranından başlama tarihini girin.'))
      if (input.issueDate > today(ctx)) throw new ValidationError(__('e-Belge ileri tarihli düzenlenemez.'))
      const receiver = receiverParty(retailReceiver(input, { city: s.senderCity, district: s.senderDistrict }))
      if (receiver.taxId !== ANONYMOUS_TCKN && isActiveOn(s.efaturaSince, input.issueDate)) {
        const t = await deps.t.taxpayers.findOne({ vkn: receiver.taxId })
        if (t?.is_efatura === 1 && (!t.efatura_since || t.efatura_since <= input.issueDate))
          throw new DomainError(__('Alıcı e-Fatura kullanıcısı; perakende e-Arşiv yerine satış faturası düzenlenmeli.'))
      }
      const invoice = retailInvoice(input)
      const issues = [
        ...partyIssues(__('Alıcı'), receiver),
        ...contentIssues({
          type: 'SATIS',
          currency: invoice.currencyCode,
          rate: invoice.rate,
          taxes: invoice.taxes.map((t) => ({ type: t.type, code: t.taxCode, rate: toRatio(t.rate), base: t.baseAmount, amount: t.amount })),
          lines: [],
        }).filter((x) => x !== 'Faturada satır yok.'),
      ]
      if (issues.length) throw new DomainError(__('e-Arşiv fatura düzenlenemez. {issues}', { issues: issues.join(' ') }))
      const d = await documents.open(ctx, {
        kind: 'earsiv',
        profile: 'EARSIVFATURA',
        invoice_type: 'SATIS',
        source_module: input.source.module,
        source_type: input.source.type,
        source_id: input.source.id,
        source_kind: 'retail',
        partner_id: input.partnerId,
        receiver_name: receiver.name,
        receiver_vkn: receiver.taxId,
        receiver_alias: '',
        issue_date: input.issueDate,
        currency_code: invoice.currencyCode,
        total: invoice.totals.payable,
        delivery_method: s.earsivDelivery,
      })
      await deps.t.retailSales.insert({ id: d.id, company_id: d.company_id, payload: JSON.stringify(input), cancelled: 0 })
      await documents.prepare(ctx, d)
      return documents.dto((await documents.bySource(input.source))!)
    },
  }
  const cancel: CommandHandlerRegistration<{ source: DocumentSourceDto; reason: string }, void> = {
    command: CancelRetailEArchive,
    access: ISSUE,
    validate: validator((r) => ({ source: readSource(r), reason: r.text('reason', { required: true, max: 500 }) ?? '' })),
    async handle({ source, reason }, ctx) {
      const d = await documents.bySource(source)
      if (!d) return
      const days = await ctx.parameters.require<number>(CANCEL_DAYS_PARAMETER, d.issue_date)
      const blocker = cancelBlocker({ kind: d.kind, status: d.status, documentNo: d.document_no, issueDate: d.issue_date }, today(ctx), days)
      if (blocker) throw new ConflictError(blocker)
      await deps.t.retailSales.update({ id: d.id }, { cancelled: 1 })
      await documents.close(ctx, d, sourceText('Satış iptal edildi: {reason}', { reason }))
    },
  }
  return { commands: [issue, cancel] }
}
