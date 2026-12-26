/**
 * Yeniden başlatma sayfası: `<div data-restart-watch="<durum adresi>" data-restart-from="<eski açılış anı>"
 * data-restart-next="<dönülecek sayfa>">`. Yeni süreç yanıt verince sonraki sayfaya geçer.
 */
const EVERY_MS = 1000
const GIVE_UP_MS = 120_000

export async function hasRestarted(url, from, get = fetch) {
  try {
    const response = await get(url, { headers: { accept: 'application/json' }, cache: 'no-store' })
    return response.ok && (await response.json()).startedAt !== from
  } catch {
    return false // sunucu kapalı; beklenen ara durum
  }
}

export function installRestartWatch() {
  const watch = () => {
    const el = document.querySelector('[data-restart-watch]')
    if (!el || el.dataset.watching) return
    el.dataset.watching = '1'
    const until = Date.now() + GIVE_UP_MS
    const check = async () => {
      if (!el.isConnected) return
      if (await hasRestarted(el.dataset.restartWatch, el.dataset.restartFrom)) window.location.replace(el.dataset.restartNext)
      else if (Date.now() < until) setTimeout(check, EVERY_MS)
      else {
        el.querySelector('[data-restart-waiting]').hidden = true
        el.querySelector('[data-restart-late]').hidden = false
      }
    }
    setTimeout(check, EVERY_MS)
  }
  document.addEventListener('turbo:load', watch)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch)
  else watch()
}
