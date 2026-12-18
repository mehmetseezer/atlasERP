/** stock ve finance olaylarından gelen, satışa işlenecek hareketler (bkz. adapters/inbound-events.ts). */
export interface InboundDelivery {
  readonly sourceType: string
  readonly orderId: string
  readonly documentId: string
  readonly documentNo: string
  readonly lines: ReadonlyArray<{ readonly lineId: string; readonly qty: string }>
}
export interface InboundInvoice {
  readonly documentId: string
  readonly documentNo: string
  readonly lines: ReadonlyArray<{
    readonly sourceType: string
    readonly orderId: string
    readonly lineId: string
    readonly qty: string
  }>
}
export interface InboundInvoiceCancel {
  readonly documentId: string
  readonly documentNo: string
}
