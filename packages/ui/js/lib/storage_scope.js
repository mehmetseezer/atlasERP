/**
 * User + company scoped localStorage helpers (favorites, recents, ...).
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */

export function getAtlasUserScope() {
  const meta = document.querySelector('meta[name="atlas-user-scope"]')
  const raw = meta && meta.content ? meta.content.trim() : 'guest:default'
  return raw || 'guest:default'
}

export function scopedKey(base) {
  return `${base}_${getAtlasUserScope()}`
}

export function readScopedJson(base, fallback) {
  try {
    const raw = localStorage.getItem(scopedKey(base))
    const parsed = JSON.parse(raw || 'null')
    return Array.isArray(parsed) ? parsed : fallback
  } catch (_) {
    return fallback
  }
}

export function writeScopedJson(base, value) {
  try {
    localStorage.setItem(scopedKey(base), JSON.stringify(value))
  } catch (_) {}
}
