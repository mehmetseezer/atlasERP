/** edocument olayları (Modül Kitapçığı edocument, "Sözleşmeler"). */
import { defineEvent } from '@atlas/sdk'

export interface EDocumentEventV1Payload {
  readonly documentId: string
  readonly kind: string
  /** 16 karakterli belge numarası */
  readonly documentNo: string
  /** ETTN */
  readonly uuid: string
  readonly source: { readonly module: string; readonly type: string; readonly id: string }
}
export interface EDocumentReasonV1Payload extends EDocumentEventV1Payload {
  readonly reason: string
}

/** Entegratör belgeyi kabul etti */
export const DocumentSentV1 = defineEvent<EDocumentEventV1Payload>('edocument.document-sent.v1')
/** Belge alıcıya ulaştı */
export const DocumentDeliveredV1 = defineEvent<EDocumentEventV1Payload>('edocument.document-delivered.v1')
/** Alıcı ticari faturayı reddetti */
export const DocumentRejectedV1 = defineEvent<EDocumentReasonV1Payload>('edocument.document-rejected.v1')
/** Belge kalıcı hataya düştü; kullanıcı düzeltmesi gerekir */
export const DocumentFailedV1 = defineEvent<EDocumentReasonV1Payload>('edocument.document-failed.v1')

type Obj = Record<string, unknown>
const obj = (v: unknown, what: string): Obj => {
  if (typeof v !== 'object' || v === null) throw new Error(`${what} nesne olmalı`)
  return v as Obj
}
const text = (v: Obj, key: string): string => {
  const value = v[key]
  if (typeof value !== 'string' || value === '') throw new Error(`${key} boş olmayan metin olmalı`)
  return value
}

export function parseEDocumentEventV1(payload: unknown): EDocumentEventV1Payload {
  const v = obj(payload, 'payload')
  const s = obj(v.source, 'source')
  return {
    documentId: text(v, 'documentId'),
    kind: text(v, 'kind'),
    documentNo: text(v, 'documentNo'),
    uuid: text(v, 'uuid'),
    source: { module: text(s, 'module'), type: text(s, 'type'), id: text(s, 'id') },
  }
}
export const parseEDocumentReasonV1 = (payload: unknown): EDocumentReasonV1Payload => ({
  ...parseEDocumentEventV1(payload),
  reason: text(obj(payload, 'payload'), 'reason'),
})
