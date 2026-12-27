/** VKN ve TCKN doğrulaması (Base iş kuralı 3); algoritmalar @atlas/kernel içinde. */
import { isValidTckn, isValidVkn, __ } from '@atlas/kernel'

export { isValidTckn, isValidVkn }

/** Boş geçilebilir; doluysa 10 hane VKN ya da 11 hane TCKN olmalı. */
export function taxNumberIssue(value: string): string | undefined {
  if (value === '') return undefined
  if (value.length === 10) return isValidVkn(value) ? undefined : __('geçerli bir VKN değil')
  if (value.length === 11) return isValidTckn(value) ? undefined : __('geçerli bir TCKN değil')
  return __('10 haneli VKN ya da 11 haneli TCKN olmalı')
}
