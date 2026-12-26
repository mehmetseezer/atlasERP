/**
 * Canlı yenileme: <turbo-stream action="refresh"> sayfayı baştan çizmez, #main-content içinde yalnızca değişen
 * kısımları günceller (ADR-0061). Kaydırma konumu, odak, yazılmakta olan alanlar, işaretli satırlar ve açık
 * menüler yerinde kalır; istek başarısızsa ekrandaki sayfaya dokunulmaz.
 *
 * Turbo'nun kendi "morph" yenilemesi Alpine'ın eklediği öğeleri ve durumu sildiği için karşılaştırmayı Alpine yapar.
 * Sunucudan gelen HTML'i sonradan değiştiren Alpine bileşeni iki isteğe bağlı işlevle uyum sağlar:
 *   beforeRefresh()  sayfaya eklediği öğeyi geçici olarak kaldırır
 *   afterRefresh()   yeni satırlara göre kendini tazeler
 */
import { isDirty } from './form_guard.js'

const WAIT_MS = 400
const RETRY_MS = 1500

/** Satırı kaydına bağlar: araya satır girince işaret ve odak başka kayda kaymaz. Yinelenen kayıt sırayla ayrılır. */
export function rowKeys(rows) {
  const seen = new Map()
  const keys = new Map()
  for (const row of rows) {
    const record = row.querySelector('[data-bulk-pick]')?.getAttribute('name') ?? row.querySelector('a[href]')?.getAttribute('href')
    if (!record) continue
    const count = seen.get(record) ?? 0
    seen.set(record, count + 1)
    keys.set(row, `${record} ${count}`)
  }
  return keys
}

const typedIn = (root) => [...root.querySelectorAll('input:not([type="hidden"]), textarea')].some((el) => el.value !== el.defaultValue)

/** Öğe olduğu gibi kalacaksa true. */
function keep(from) {
  if (from.nodeType !== Node.ELEMENT_NODE) return false
  if (from === document.activeElement && from.matches('textarea, select')) return true
  if (from.matches('dialog[open]')) return true
  // Sütun menüsü başlığa sonradan yerleşir; başlıklar aynı sayfada değişmez.
  if (from.matches('th[data-fluent-enhanced]')) return true
  if (from.matches('turbo-frame[src]')) {
    if (from.hasAttribute('complete') && !typedIn(from)) from.reload()
    return true
  }
  return false
}

function notify(main, Alpine, hook) {
  for (const el of main.querySelectorAll('[x-data]')) {
    if (typeof el._x_dataStack?.[0]?.[hook] === 'function') Alpine.$data(el)[hook]()
  }
}

export function morphMain(Alpine, main, next) {
  const top = main.scrollTop
  notify(main, Alpine, 'beforeRefresh')
  // Adı olmayan alanların kimliği her çizimde rastgele üretilir; yalnızca iki tarafta da olan kimlik eşleştirir.
  const ids = new Set([...next.querySelectorAll('[id]')].map((el) => el.id).filter((id) => document.getElementById(id)))
  const keys = new Map([...rowKeys(main.querySelectorAll('tr')), ...rowKeys(next.querySelectorAll('tr'))])
  Alpine.morph(main, next, {
    key: (el) => el.getAttribute('key') || (ids.has(el.id) && el.id) || keys.get(el),
    updating(from, to, childrenOnly, skip) {
      if (keep(from)) return skip()
      if (from === document.activeElement && from.matches('input')) to.setAttribute('value', from.getAttribute('value') ?? '')
      // Bileşenin sunucudan aldığı değer değiştiyse eski durumla sürdürülmez, baştan kurulur.
      if (from.nodeType === Node.ELEMENT_NODE && from.getAttribute('x-data') !== to.getAttribute('x-data')) {
        from.replaceWith(to.cloneNode(true))
        skip()
      }
    },
  })
  main.scrollTop = top
  Alpine.nextTick(() => {
    notify(main, Alpine, 'afterRefresh')
    main.scrollTop = top
    document.dispatchEvent(new CustomEvent('turbo:render', { detail: { renderMethod: 'morph' } }))
  })
}

async function refresh(Alpine) {
  const { href } = window.location
  let html
  try {
    const response = await fetch(href, { headers: { Accept: 'text/html' }, credentials: 'same-origin' })
    // Oturum kapandıysa giriş sayfasına yönlenir; ekrandaki sayfa kalır.
    if (!response.ok || response.redirected) return
    html = await response.text()
  } catch {
    return
  }
  // İstek sürerken başka sayfaya geçilmiş ya da formda yazmaya başlanmış olabilir.
  if (window.location.href !== href) return
  if (isDirty()) return schedule(Alpine, RETRY_MS)
  const next = new DOMParser().parseFromString(html, 'text/html').getElementById('main-content')
  const main = document.getElementById('main-content')
  if (next && main) morphMain(Alpine, main, next)
}

let timer = null
let running = false
let again = false

function schedule(Alpine, delay) {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    timer = null
    // Kaydedilmemiş form güncellenmez: gizli sürüm alanı da yenilenir ve başkasının değişikliği sessizce ezilirdi.
    if (document.hidden || isDirty()) return schedule(Alpine, RETRY_MS)
    if (running) {
      again = true
      return
    }
    running = true
    await refresh(Alpine).finally(() => (running = false))
    if (again) {
      again = false
      schedule(Alpine, WAIT_MS)
    }
  }, delay)
}

export function installPageRefresh(Alpine, Turbo) {
  Turbo.StreamActions.refresh = () => {
    // Art arda gelen olaylar tek yenilemede toplanır.
    if (!timer) schedule(Alpine, WAIT_MS)
  }
  document.addEventListener('turbo:load', () => {
    clearTimeout(timer)
    timer = null
    again = false
  })
}
