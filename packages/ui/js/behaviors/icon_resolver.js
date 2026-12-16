/**
 * window.AtlasIcon — hybrid SVG / PNG / Fluent ikon sınıfı çözücüsü used by Alpine templates.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */

export function installIconResolver() {
  window.AtlasIcon = {
    resolve(icon, fallback = 'ti ti-apps') {
      const raw = String(icon || '').trim()
      if (!raw) return { kind: 'tabler', className: fallback }
      if (raw.startsWith('svg:')) {
        const slug = raw.slice(4).trim()
        if (/^[a-z0-9_-]+$/i.test(slug)) {
          return { kind: 'svg', src: `/addon-assets/${slug}/icon.svg` }
        }
      }
      if (raw.startsWith('addon:')) {
        const rest = raw.slice(6).trim()
        const [slug, ...parts] = rest.split('/')
        const file = parts.join('/')
        if (slug && file && /^[a-z0-9_-]+$/i.test(slug) && !file.includes('..')) {
          return {
            kind: file.toLowerCase().endsWith('.svg') ? 'svg' : 'image',
            src: `/addon-assets/${slug}/${file}`,
          }
        }
      }
      if (raw.startsWith('img:')) {
        const p = raw.slice(4).trim()
        if (
          (p.startsWith('/') || p.startsWith('http://') || p.startsWith('https://')) &&
          !p.includes('..')
        ) {
          return { kind: 'image', src: p }
        }
      }
      if (
        (raw.startsWith('/') || raw.startsWith('http://') || raw.startsWith('https://')) &&
        !raw.includes('..')
      ) {
        return { kind: raw.toLowerCase().endsWith('.svg') ? 'svg' : 'image', src: raw }
      }
      if (raw.startsWith('ti ')) {
        return { kind: 'tabler', className: raw }
      }
      return { kind: 'tabler', className: fallback }
    },
    isAsset(icon) {
      const r = this.resolve(icon)
      return r.kind === 'svg' || r.kind === 'image'
    },
    assetSrc(icon) {
      return this.resolve(icon).src || ''
    },
    tablerClass(icon, fallback = 'ti ti-apps') {
      return this.resolve(icon, fallback).className || fallback
    },
  }
}
