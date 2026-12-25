/**
 * Tasarlanan sayfada öğenin kendi CSS'i ve JS'i (ADR-0016). Kaynak sayfa tanımındadır; buradan
 * `resources/pages/<sayfa>.css` ve `.js` üretilir. CSS `@scope` ile yalnızca kendi öğesine uygulanır,
 * JS sayfaya gömülmez, ayrı dosyadan yüklenir (CSP script-src 'self').
 */
import { createHash } from 'node:crypto'
import { PlanError } from './plan.ts'

/** Hazır görünüm ayarları: ad → değerler. Sınıfları packages/ui/css/components/page_styles.css dosyasındadır. */
export const PAGE_STYLES = {
  padding: ['small', 'medium', 'large'],
  margin: ['small', 'medium', 'large'],
  background: ['surface', 'subtle', 'info', 'success', 'warning', 'danger'],
  color: ['muted', 'brand', 'success', 'warning', 'danger'],
  size: ['small', 'large', 'huge'],
  weight: ['normal', 'bold'],
  align: ['start', 'center', 'end'],
  border: ['thin', 'strong', 'brand'],
  radius: ['none', 'medium', 'large'],
  shadow: ['soft', 'strong'],
  hide: ['phone', 'print'],
} as const satisfies Record<string, readonly string[]>

export interface PageCode {
  readonly name: string
  readonly css?: string
  readonly js?: string
}

const MAX_CSS = 10_000
const MAX_JS = 20_000

/** Süslü ayracı kapanmayan CSS sonraki öğelerin kurallarını bozar; yorum ve metin dışındaki yapı denetlenir. */
export function checkCss(at: string, css: string): void {
  if (css.length > MAX_CSS) throw new PlanError(`${at}: en çok ${MAX_CSS} karakter`)
  if (css.includes('</')) throw new PlanError(`${at}: "</" kullanılamaz`)
  let depth = 0
  let code = ''
  for (let i = 0; i < css.length; i++) {
    const c = css[i]!
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2)
      if (end < 0) throw new PlanError(`${at}: kapanmayan yorum`)
      i = end + 1
      continue
    }
    if (c === '\\') {
      i++
      continue
    }
    if (c === '"' || c === "'") {
      let end = i + 1
      while (end < css.length && css[end] !== c && css[end] !== '\n') end += css[end] === '\\' ? 2 : 1
      if (css[end] !== c) throw new PlanError(`${at}: kapanmayan tırnak`)
      i = end
      continue
    }
    if (c === '{') depth++
    if (c === '}' && --depth < 0) throw new PlanError(`${at}: fazladan "}"`)
    code += c
  }
  if (depth) throw new PlanError(`${at}: "{" kapanmamış`)
  if (/@(import|font-face|keyframes|layer|property|namespace|charset)\b/i.test(code)) throw new PlanError(`${at}: @import, @font-face, @keyframes gibi sayfanın tamamını etkileyen kurallar kullanılamaz`)
  if (/position\s*:\s*fixed/i.test(code)) throw new PlanError(`${at}: "position: fixed" öğeyi sayfanın üstüne çıkarır; absolute ya da sticky kullanın`)
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => unknown

/** Yalnızca derler, çalıştırmaz: gövde kendi başına geçerli olmalıdır. */
export function checkJs(at: string, js: string): void {
  if (js.length > MAX_JS) throw new PlanError(`${at}: en çok ${MAX_JS} karakter`)
  try {
    new AsyncFunction('el', 'signal', `"use strict";\n${js}\n`)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    throw new PlanError(`${at}: JavaScript yazım hatası: ${error.message}`)
  }
}

const indent = (text: string, by: string) => text.trim().split('\n').map((l) => (l.trim() ? by + l : '')).join('\n')

export const scopedCss = (scope: string, items: readonly PageCode[]): string =>
  items
    .filter((x) => x.css)
    .map((x) => `@scope ([data-page="${scope}"] [data-el="${x.name}"]) {\n  :scope {\n${indent(x.css!, '    ')}\n  }\n}\n`)
    .join('\n')

export const pageModule = (items: readonly PageCode[]): string =>
  `export default {\n${items.filter((x) => x.js).map((x) => `'${x.name}': async (el, signal) => {\n${x.js!.trim()}\n},\n`).join('\n')}}\n`

/** Dosya değişince tarayıcı yenisini alır. */
export const stamp = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 10)
