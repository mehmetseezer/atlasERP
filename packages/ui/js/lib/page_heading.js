/**
 * Sayfanın kendi adı: kayıtta "SS-2026-00001 · Marmara Market", listede başlık.
 * Tarayıcı sekmesi, çalışma sekmeleri ve son kullanılanlar bu adı gösterir; menü adı tek başına
 * aynı türden iki kaydı ayırt etmez.
 */
const clean = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

export function pageHeading(root = document) {
  const main = root.querySelector('#main-content')
  const title = clean(main?.querySelector('h1'))
  const number = clean(main?.querySelector('.ax-record__no'))
  return number && number !== title ? [number, title].filter(Boolean).join(' · ') : title
}

/** 'Siparişler · Atlas ERP' → 'SS-2026-00001 · Marmara Market · Siparişler · Atlas ERP' */
export function composeTitle(heading, title) {
  if (!heading || title.startsWith(heading)) return title
  return `${heading} · ${title}`
}
