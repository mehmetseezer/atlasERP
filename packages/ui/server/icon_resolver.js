/**
 * Atlas Icon Engine — Hybrid Multi-Format Icon Resolver
 *
 * Supports:
 *   1. Built-in Fluent 2 SVG module icons: `svg:sales` -> `/icons/modules/sales.svg`
 *   2. Explicit image/SVG paths or URLs: `img:/uploads/logo.png`, `/icons/custom/x.svg`, `https://...`
 *   3. Atlas ikon sınıfları (Fluent UI System Icons, CSS mask): `ti ti-headset`
 *   4. Safe fallback icon when empty or invalid
 */

/**
 * @typedef {'svg' | 'image' | 'tabler' | 'fallback'} ResolvedIconKind
 * @typedef {{ kind: ResolvedIconKind, src?: string, className?: string, alt: string }} ResolvedIcon
 */

const SAFE_SLUG_REGEX = /^[a-z0-9_-]+$/i
const SAFE_PATH_REGEX = /^(\/[a-zA-Z0-9._/-]+|https?:\/\/[^\s"'<>]+)$/
const SAFE_TABLER_REGEX = /^ti\s+ti-[a-z0-9-]+(\s+[a-z0-9-:[\]/]+)*$/i

/**
 * @param {string | null | undefined} icon
 * @param {{ fallback?: string, alt?: string }} [options]
 * @returns {ResolvedIcon}
 */
export function resolveIcon(icon, options) {
  const raw = String(icon ?? '').trim()
  const alt = options?.alt || ''
  const fallback = options?.fallback || 'ti ti-apps'

  if (!raw) {
    return resolveFallback(fallback, alt)
  }

  // 1. Self-contained addon SVG shorthand: `svg:helpdesk` -> `/addon-assets/helpdesk/icon.svg`
  if (raw.startsWith('svg:')) {
    const slug = raw.slice(4).trim()
    if (SAFE_SLUG_REGEX.test(slug)) {
      return {
        kind: 'svg',
        src: `/addon-assets/${slug}/icon.svg`,
        alt,
      }
    }
    return resolveFallback(fallback, alt)
  }

  // 1b. Self-contained addon custom asset: `addon:helpdesk/icon.png` -> `/addon-assets/helpdesk/icon.png`
  if (raw.startsWith('addon:')) {
    const rest = raw.slice(6).trim()
    const [slug, ...fileParts] = rest.split('/')
    const filePath = fileParts.join('/')
    if (
      slug &&
      filePath &&
      SAFE_SLUG_REGEX.test(slug) &&
      SAFE_PATH_REGEX.test(`/${filePath}`) &&
      !filePath.includes('..')
    ) {
      return {
        kind: filePath.toLowerCase().endsWith('.svg') ? 'svg' : 'image',
        src: `/addon-assets/${slug}/${filePath}`,
        alt,
      }
    }
    return resolveFallback(fallback, alt)
  }

  // 2. Explicit image prefix: `img:/uploads/foo.png` or `img:https://...`
  if (raw.startsWith('img:')) {
    const path = raw.slice(4).trim()
    if (SAFE_PATH_REGEX.test(path) && !path.includes('..')) {
      return {
        kind: path.toLowerCase().endsWith('.svg') ? 'svg' : 'image',
        src: path,
        alt,
      }
    }
    return resolveFallback(fallback, alt)
  }

  // 3. Direct safe asset path or URL (`/icons/...`, `https://...`)
  if (
    (raw.startsWith('/') || raw.startsWith('http://') || raw.startsWith('https://')) &&
    SAFE_PATH_REGEX.test(raw) &&
    !raw.includes('..')
  ) {
    return {
      kind: raw.toLowerCase().endsWith('.svg') ? 'svg' : 'image',
      src: raw,
      alt,
    }
  }

  // 4. Atlas ikon sınıfı (`ti ti-headset`), Fluent ikonuna eşlenir (packages/ui/icons/map.json)
  if (raw.startsWith('ti ') && SAFE_TABLER_REGEX.test(raw)) {
    return {
      kind: 'tabler',
      className: raw,
      alt,
    }
  }

  return resolveFallback(fallback, alt)
}

/** @returns {ResolvedIcon} */
function resolveFallback(fallback, alt) {
  if (fallback.startsWith('svg:')) {
    const slug = fallback.slice(4).trim()
    if (SAFE_SLUG_REGEX.test(slug)) {
      return { kind: 'svg', src: `/addon-assets/${slug}/icon.svg`, alt }
    }
  }
  if (fallback.startsWith('ti ')) {
    return { kind: 'tabler', className: fallback, alt }
  }
  return { kind: 'fallback', className: 'ti ti-apps', alt }
}
