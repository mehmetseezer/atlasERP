/**
 * Ürün reçeteleri: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */
import { __ } from '@atlas/kernel'

/** Kuralların gördüğü satır alanları */
export interface BomLineValues {
  readonly variantId: string
  readonly qty: string
  readonly uomCode?: string | null | undefined
  readonly scrapPercent: string
  readonly operationNo?: number | null | undefined
}

/**
 * Belge kesinleşmeden önce çalışır ("satır ister" işaretli düğmeler); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function bomProblems(lines: readonly BomLineValues[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push(__('En az bir malzeme girin.'))
  return problems
}
