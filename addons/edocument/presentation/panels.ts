/** Fatura ekranındaki "e-Belge" panelinin verisi. */
import { __ } from '@atlas/kernel'
import type { EDocumentDto, InvoicePlanDto } from '../contracts/index.ts'
import { DOCUMENT_STATUS, INVOICE_TYPE, KIND, PROFILE } from './http/labels.ts'

/** Panel bağlamında adres üretici yoktur; yollar modülün kendi rotalarıdır. */
export function documentPanel(doc: EDocumentDto | null, plan: InvoicePlanDto): Readonly<Record<string, unknown>> | undefined {
  if (doc)
    return {
      doc: {
        no: doc.documentNo,
        uuid: doc.uuid,
        kind: KIND[doc.kind],
        profile: PROFILE[doc.profile],
        type: INVOICE_TYPE[doc.invoiceType],
        badge: DOCUMENT_STATUS[doc.status],
        detail: doc.statusDetail || doc.responseReason,
        href: `/edocument/${doc.kind}/${doc.id}`,
      },
      plan: null,
    }
  if (plan.outcome === 'none') return undefined
  return {
    doc: null,
    plan: {
      outcome: plan.outcome,
      text:
        plan.outcome === 'document'
          ? __('Kesinleşince {kind} oluşur: {profile}, {invoiceType}.', { kind: KIND[plan.kind], profile: PROFILE[plan.profile], invoiceType: INVOICE_TYPE[plan.invoiceType] })
          : plan.outcome === 'unsupported'
            ? __('{reason} Fatura, finans serisinden numara alır; e-belgesini GİB portalından düzenleyin.', { reason: plan.reason })
            : '',
      issues: plan.outcome === 'blocked' ? plan.issues : [],
      taxpayerHref:
        plan.outcome === 'blocked' && plan.taxpayerToCheck ? `/edocument/taxpayers?partner=${plan.taxpayerToCheck}` : '',
    },
  }
}

/** Transfer ekranındaki "e-İrsaliye" paneli; e-İrsaliyesi olmayan tamamlanmış sevkte düzenleme düğmesi taşır. */
export function despatchPanel(
  doc: EDocumentDto | null,
  transfer: { readonly id: string; readonly due: boolean }
): Readonly<Record<string, unknown>> | undefined {
  if (doc)
    return {
      doc: {
        no: doc.documentNo,
        uuid: doc.uuid,
        badge: DOCUMENT_STATUS[doc.status],
        detail: doc.statusDetail || doc.responseReason,
        fixable: doc.status === 'error',
        href: `/edocument/eirsaliye/${doc.id}`,
      },
      issue: '',
    }
  return transfer.due ? { doc: null, issue: `/edocument/eirsaliye/new?transfer=${transfer.id}` } : undefined
}
