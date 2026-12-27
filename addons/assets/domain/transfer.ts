/**
 * Kıymet transferleri: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */
import { __ } from '@atlas/kernel'

/** Kuralların gördüğü satır alanları */
export interface TransferLineValues {
  readonly assetId: string
  readonly note?: string | null | undefined
}

/**
 * Belge kesinleşmeden önce çalışır ("satır ister" işaretli düğmeler); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function transferProblems(lines: readonly TransferLineValues[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push(__('En az bir satır girin.'))
  return problems
}
