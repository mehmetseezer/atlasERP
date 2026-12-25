/**
 * Bakım planları: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */

/** Kuralların gördüğü satır alanları */
export interface PlanLineValues {
  readonly variantId?: string | null | undefined
  readonly partName?: string | null | undefined
  readonly qty: string
}

/**
 * Belge kesinleşmeden önce çalışır ("satır ister" işaretli düğmeler); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function planProblems(lines: readonly PlanLineValues[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push('En az bir satır girin.')
  return problems
}
