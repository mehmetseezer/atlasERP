import type { PrintDocument } from '@atlas/sdk'

/** PDF üretici portu (ADR-0041); uygulaması composition root'tadır (apps/server/start/pdf.ts). */
export interface PdfRenderer {
  render(document: PrintDocument): Promise<Uint8Array>
}
