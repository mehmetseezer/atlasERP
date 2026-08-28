export interface SalesOrderConfirmedPayload {
  orderId: number
  ref: string
  lines: Array<{
    productId: number
    productName: string
    qty: number
  }>
}

export interface PurchaseOrderConfirmedPayload {
  orderId: number
  ref: string
  lines: Array<{
    productId: number
    productName: string
    qty: number
  }>
}

declare module '@adonisjs/core/types' {
  export interface EventsList {
    'sales:order_confirmed': SalesOrderConfirmedPayload
    'purchase:order_confirmed': PurchaseOrderConfirmedPayload
  }
}
