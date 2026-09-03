/**
 * ⚡ Quality Module Event Types (TypeScript Declaration Merging)
 */

export interface QualityCheckFailedPayload {
  checkId: number
  code: string
  productId: number
  inspectorName: string
  reason?: string
}

declare module '@adonisjs/core/types' {
  export interface EventsList {
    'quality:check_failed': QualityCheckFailedPayload
  }
}
