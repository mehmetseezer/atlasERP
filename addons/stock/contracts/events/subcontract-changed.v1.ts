/**
 * stock.subcontract-changed.v1: fason hizmet ihtiyacının son durumu (ADR-0020). Yük her seferinde toplam durumu taşır;
 * olayın tekrar gelmesi sonucu değiştirmez. purchase taslak hizmet siparişini ve hizmetin kabulünü bundan üretir.
 */
import { defineEvent } from '@atlas/sdk'
import { decimal, obj, optText, text } from './parse.ts'

export interface SubcontractChangedV1Payload {
  /** Fason operasyon: `manufacturing.subcontract` */
  readonly sourceType: string
  readonly sourceId: string
  /** Görünen belge no (ör. iş emri numarası) */
  readonly sourceNo: string
  readonly partnerId: string
  readonly serviceVariantId: string
  readonly warehouseId: string
  /** İstenen toplam hizmet miktarı */
  readonly qty: string
  /** Şimdiye kadar teslim alınan toplam miktar */
  readonly qtyReceived: string
  /** '' olabilir */
  readonly neededBy: string
  readonly cancelled: boolean
}

export const SubcontractChangedV1 = defineEvent<SubcontractChangedV1Payload>('stock.subcontract-changed.v1')

export function parseSubcontractChangedV1(payload: unknown): SubcontractChangedV1Payload {
  const v = obj(payload)
  return {
    sourceType: text(v, 'sourceType'),
    sourceId: text(v, 'sourceId'),
    sourceNo: optText(v, 'sourceNo'),
    partnerId: text(v, 'partnerId'),
    serviceVariantId: text(v, 'serviceVariantId'),
    warehouseId: text(v, 'warehouseId'),
    qty: decimal(v, 'qty'),
    qtyReceived: decimal(v, 'qtyReceived'),
    neededBy: optText(v, 'neededBy'),
    cancelled: v['cancelled'] === true,
  }
}
