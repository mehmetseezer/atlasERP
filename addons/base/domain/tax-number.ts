/** VKN ve TCKN doğrulaması (Base iş kuralı 3); algoritmalar @atlas/kernel içinde. */
import { isValidTckn, isValidVkn } from '@atlas/kernel'

export { isValidTckn, isValidVkn }

/** Boş geçilebilir; doluysa 10 hane VKN ya da 11 hane TCKN olmalı. */
export function taxNumberIssue(value: string): string | undefined {
  if (value === '') return undefined
  if (value.length === 10) return isValidVkn(value) ? undefined : 'geçerli bir VKN değil'
  if (value.length === 11) return isValidTckn(value) ? undefined : 'geçerli bir TCKN değil'
  return '10 haneli VKN ya da 11 haneli TCKN olmalı'
}
