/**
 * Fluent UI System Icons -> icons.css üretir.
 *
 * Bileşenler `<i class="ti ti-<ad>">` sınıf API'sini korur. Her ad, map.json'da bir
 * Fluent ikonuna eşlenir ("ad:filled" dolu varyantı seçer). Çıktı CSS mask kullanır:
 * renk `currentColor`, boyut `font-size` ile gelir. Yeni ikon eklemek için map.json'a
 * satır ekleyip `npm run icons -w @atlas/ui` çalıştırın.
 *
 * `--ti-on` aynı ikonun dolu hâlidir; Fluent Nav gibi seçili öğeler onu gösterir.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const iconsDir = join(dirname(require.resolve('@fluentui/svg-icons/package.json')), 'icons')
const map = JSON.parse(readFileSync(join(here, 'map.json'), 'utf8'))

const encode = (svg) =>
  svg
    .replace(/\s(width|height)="\d+"/g, '')
    .replace(/"/g, "'")
    .replace(/[<>#%{}\n]/g, (c) => encodeURIComponent(c))

const rules = []
for (const [name, target] of Object.entries(map).sort(([a], [b]) => a.localeCompare(b))) {
  const [icon, style = 'regular'] = target.split(':')
  const file = (variant) => join(iconsDir, `${icon}_20_${variant}.svg`)
  const url = (variant) => `url("data:image/svg+xml,${encode(readFileSync(file(variant), 'utf8').trim())}")`
  const on = style === 'regular' && existsSync(file('filled')) ? `;--ti-on:${url('filled')}` : ''
  rules.push(`.ti-${name}{--ti:${url(style)}${on}}`)
}

const css = `/* Üretilmiş dosya: packages/ui/icons/build.mjs. Elle düzenlemeyin.
 * Kaynak: Fluent UI System Icons (MIT), 20px regular/filled. */
.ti{display:inline-block;flex-shrink:0;width:1em;height:1em;vertical-align:-0.125em;background-color:currentColor;-webkit-mask:var(--ti,none) center/contain no-repeat;mask:var(--ti,none) center/contain no-repeat;font-style:normal}
.ti-spin,.ti-loader,.ti-loader-2{animation:ti-spin 0.9s linear infinite}
@keyframes ti-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.ti-spin,.ti-loader,.ti-loader-2{animation:none}}
${rules.join('\n')}
`
writeFileSync(join(here, '..', 'css', 'icons.css'), css)
console.log(`icons.css: ${rules.length} ikon, ${(css.length / 1024).toFixed(1)} KB`)
