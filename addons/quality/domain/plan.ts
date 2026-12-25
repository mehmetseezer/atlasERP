/**
 * Kontrol planları: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */

/** Kuralların gördüğü satır alanları */
export interface PlanLineValues {
  readonly name: string
  readonly kind: 'measure' | 'pass_fail' | 'select'
  readonly unit?: string | null | undefined
  readonly nominal?: string | null | undefined
  readonly lowerLimit?: string | null | undefined
  readonly upperLimit?: string | null | undefined
  readonly choices?: string | null | undefined
  readonly accepted?: string | null | undefined
  readonly critical?: boolean
}

/**
 * Belge kesinleşmeden önce çalışır (her kaydetmede); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function planProblems(lines: readonly PlanLineValues[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push('En az bir satır girin.')
  return problems
}
