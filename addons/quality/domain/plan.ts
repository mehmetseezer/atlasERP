/**
 * Kontrol planları: özellik satırlarının kuralları (iskelet: atlas make:entity). Saf TypeScript, I/O yok.
 */

import { QTY, parse } from './decimal.ts'
import { optionsOf } from './measurement.ts'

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

/** "1. satır (Çap): ..." biçiminde sorunlar; boş liste planın uygun olduğunu söyler. */
export function planProblems(lines: readonly PlanLineValues[]): string[] {
  if (!lines.length) return ['En az bir özellik girin.']
  return lines.flatMap((line, i) => {
    const problem = lineProblem(line)
    return problem ? [`${i + 1}. satır (${line.name}): ${problem}`] : []
  })
}

function lineProblem(line: PlanLineValues): string | undefined {
  if (line.kind === 'measure') {
    if (!line.lowerLimit && !line.upperLimit) return 'ölçüm için alt ya da üst limit girin.'
    const [low, mid, high] = [line.lowerLimit, line.nominal, line.upperLimit].map((x) => (x ? parse(x, QTY) : null))
    if (low !== null && high !== null && low! > high!) return 'alt limit üst limitten büyük olamaz.'
    if (mid !== null && ((low !== null && mid! < low!) || (high !== null && mid! > high!))) return 'hedef değer limitlerin arasında olmalı.'
    return undefined
  }
  if (line.kind === 'select') {
    const choices = optionsOf(line.choices)
    const accepted = optionsOf(line.accepted)
    if (choices.length < 2) return 'en az iki seçenek girin (virgülle ayırın).'
    if (!accepted.length) return 'uygun sayılan seçeneği girin.'
    const unknown = accepted.filter((x) => !choices.includes(x))
    if (unknown.length) return `uygun sayılan "${unknown.join(', ')}" seçeneklerde yok.`
  }
  return undefined
}
