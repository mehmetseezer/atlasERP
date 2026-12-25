/**
 * AQL tabloları: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */

/** Kuralların gördüğü satır alanları */
export interface AqlTableLineValues {
  readonly lotFrom: number
  readonly lotTo?: number | null | undefined
  readonly sampleSize: number
  readonly acceptNumber: number
}

/**
 * Belge kesinleşmeden önce çalışır (her kaydetmede); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function aqlTableProblems(lines: readonly AqlTableLineValues[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push('En az bir satır girin.')
  return problems
}
