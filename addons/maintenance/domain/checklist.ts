/**
 * Kontrol listeleri: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */
import { __ } from '@atlas/kernel'

/** Kuralların gördüğü satır alanları */
export interface ChecklistLineValues {
  readonly question: string
  readonly kind: 'yes_no' | 'measure' | 'note'
  readonly mandatory?: boolean
  readonly unit?: string | null | undefined
  readonly minValue?: string | null | undefined
  readonly maxValue?: string | null | undefined
}

/**
 * Belge kesinleşmeden önce çalışır (her kaydetmede); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function checklistProblems(lines: readonly ChecklistLineValues[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push(__('En az bir satır girin.'))
  return problems
}
