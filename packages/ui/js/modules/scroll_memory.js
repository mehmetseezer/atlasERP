/**
 * Kaydırma konumu. Sayfa değil #main-content ve kenar menü kaydığı için Turbo'nun kendi hatırlaması bunları kapsamaz.
 *
 * - Geri, ileri ve yenilemede içerik kaldığı yerden açılır.
 * - Kayıttan sonra aynı sayfaya dönülürse sayfa başa sarmaz (ör. belgeye satır eklemek).
 * - Kenar menü aynı modülde yerini ve açık/kapalı bölümlerini korur; seçili sayfa her zaman görünür.
 */
import { cssRect } from '../lib/zoom.js'
import { withoutNotice } from './notices.js'

const PAGES_KEY = 'atlas_page_scroll'
const MENU_KEY = 'atlas_menu_scroll'
const MAX_PAGES = 50

function read(key, fallback) {
  try {
    return JSON.parse(sessionStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

function write(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* depolama kapalı: konum hatırlanmaz */
  }
}

/** [[adres, konum], …]; en son gezilen başta. */
export function storePosition(entries, path, top) {
  const rest = entries.filter(([key]) => key !== path)
  return (top > 0 ? [[path, top], ...rest] : rest).slice(0, MAX_PAGES)
}

const pageKey = () => withoutNotice(window.location.href) ?? window.location.pathname + window.location.search
const menu = () => document.querySelector('#app-sidebar nav')
const sections = (nav) => [...nav.querySelectorAll('button[aria-expanded]')]

function saveMenu() {
  const nav = menu()
  if (!nav) return
  write(MENU_KEY, {
    module: nav.getAttribute('aria-label'),
    top: nav.scrollTop,
    open: sections(nav).map((button) => [button.textContent.trim(), button.getAttribute('aria-expanded') === 'true']),
  })
}

function restoreMenu(Alpine) {
  const nav = menu()
  if (!nav) return
  const saved = read(MENU_KEY, null)
  const place = () => {
    if (saved?.module === nav.getAttribute('aria-label')) nav.scrollTop = saved.top
    const active = nav.querySelector('[aria-current="page"]')
    if (!active?.offsetParent) return
    const item = cssRect(active)
    const box = cssRect(nav)
    if (item.top < box.top) nav.scrollTop -= box.top - item.top
    else if (item.bottom > box.bottom) nav.scrollTop += item.bottom - box.bottom
  }
  place()
  if (saved?.module !== nav.getAttribute('aria-label')) return
  // Bölümler ve sık kullanılanlar Alpine açılınca çizilir; konum onlardan sonra kesinleşir.
  Alpine.nextTick(() => {
    const open = new Map(saved.open)
    for (const button of sections(nav)) {
      const state = button.parentElement?._x_dataStack?.[0]
      const before = open.get(button.textContent.trim())
      if (!state || !('open' in state) || before === undefined) continue
      state.open = before || Boolean(button.parentElement.querySelector('[aria-current="page"]'))
    }
    Alpine.nextTick(place)
  })
}

export function installScrollMemory(Alpine) {
  let current = pageKey()
  let returning = ['reload', 'back_forward'].includes(performance.getEntriesByType('navigation')[0]?.type)
  let top = 0
  let saved = null // başarılı kaydın yapıldığı sayfa: { path, top }

  const savePage = () => write(PAGES_KEY, storePosition(read(PAGES_KEY, []), current, top))
  const restorePage = () => {
    const main = document.getElementById('main-content')
    const saved = read(PAGES_KEY, []).find(([key]) => key === pageKey())?.[1]
    if (main && saved) main.scrollTop = saved
  }

  document.addEventListener(
    'scroll',
    ({ target }) => {
      if (target.id === 'main-content') top = target.scrollTop
    },
    { capture: true, passive: true }
  )
  const leave = () => {
    savePage()
    saveMenu()
  }
  window.addEventListener('pagehide', leave)
  document.addEventListener('turbo:visit', ({ detail }) => (returning = detail.action === 'restore'))
  document.addEventListener('turbo:before-render', leave)
  document.addEventListener('turbo:submit-end', ({ target, detail }) => {
    if (detail.success && !target.closest('turbo-frame')) saved = { path: window.location.pathname, top }
  })
  document.addEventListener('turbo:render', ({ detail }) => {
    if (detail.renderMethod === 'morph') return
    current = pageKey()
    top = 0
    restoreMenu(Alpine)
    if (returning) restorePage()
    // Bağlantı içeren sonuç şeridi sayfanın başındadır (modules/notices.js); görülmesi için başta kalınır.
    else if (saved?.path === window.location.pathname && withoutNotice(window.location.href) === null)
      document.getElementById('main-content').scrollTop = saved.top
  })
  let first = true
  document.addEventListener('turbo:load', () => {
    if (first) restoreMenu(Alpine)
    first = false
    current = pageKey()
    if (returning) Alpine.nextTick(restorePage)
    returning = false
    saved = null
  })
}
