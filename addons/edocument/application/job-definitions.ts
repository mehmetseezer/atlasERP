/** Arka plan işleri; ağ çağrıları yalnızca bunların içinde yapılır (application/jobs.ts). */
import { defineJob } from '@atlas/sdk'

export const SendDocumentJob = defineJob<{ documentId: string }>('edocument.send-document')
/** e-Arşiv iptalini entegratöre iletir */
export const CancelDocumentJob = defineJob<{ documentId: string }>('edocument.cancel-document')
/** Yük numarayı değil kaydın kimliğini taşır: iş kuyruğu şifrelenmez (ADR-0017). */
export const CheckTaxpayerJob = defineJob<{ taxpayerId: string }>('edocument.check-taxpayer')
export const RefreshTaxpayersJob = defineJob<void>('edocument.refresh-taxpayers')
/** Entegratör ekranındaki "Bağlantıyı sına" */
export const TestConnectionJob = defineJob<{ providerCode: string; environment: 'test' | 'live' }>(
  'edocument.test-connection'
)
export const PollDocumentsJob = defineJob<void>('edocument.poll-documents')
/** Gelen kutusunu entegratörden alır */
export const SyncInboxJob = defineJob<void>('edocument.sync-inbox')
/** Kabul ya da ret yanıtını entegratöre iletir */
export const RespondInboxJob = defineJob<{ inboxId: string }>('edocument.respond-inbox')
