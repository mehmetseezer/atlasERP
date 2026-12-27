/**
 * Tarayıcı metinleri (ADR-0064). Yerleşim, dil Türkçe değilse kataloğu bu paketten önce yükler (`/i18n/en.js`);
 * kaynak metin anahtardır, çevirisi olmayan metin olduğu gibi görünür.
 */
/** @param {string} source @param {Record<string, unknown>} [params] */
export function __(source, params) {
  const text = globalThis.__atlasI18n?.[source] ?? source
  if (!params) return text
  return text.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name) => (Object.hasOwn(params, name) ? String(params[name] ?? '') : whole))
}
