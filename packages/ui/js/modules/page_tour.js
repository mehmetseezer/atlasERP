/**
 * Sayfa tanıtım turu (ADR-0062): ekranı karartıp öğeleri tek tek gösterir. Üst çubuktaki soru işaretiyle ya da `#tour`
 * ile biten adresle başlar; kendiliğinden yalnızca ana sayfada, kullanıcı başına bir kez. Adımlar lib/tour_steps.js içinde kurulur.
 *
 * Katman <body> dışına eklenir: Turbo'nun sayfa değişimi ve canlı yenileme ona dokunmaz, sayfa önbelleğine girmez.
 * Hedef her karede yeniden ölçülür; kaydırma, açılan bölüm ya da yenilenen satır vurguyu kaydırmaz.
 */
import { __ } from '../lib/i18n.js'
import { getCsrfToken } from '../lib/csrf.js'
import { PARTS, placeCard, tourSteps } from '../lib/tour_steps.js'
import { cssRect, cssViewport } from '../lib/zoom.js'

/** Kendiliğinden başlamadan önce sayfanın yerleşmesi ve kullanıcının işe koyulup koyulmadığı beklenir. */
const SETTLE_MS = 800
const PAD = 4

const shown = (el) => {
  const r = el.getBoundingClientRect()
  // Telefonda kapalı menü ekranın dışında durur; kaydırınca görünecek öğe ise anlatılabilir.
  return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && getComputedStyle(el).visibility !== 'hidden'
}
const firstShown = (elements) => [...elements].find(shown) ?? null
const wordsOf = (el) => el.textContent.replace(/\s+/g, ' ').trim()

/** Adımın hedefi (packages/sdk tours.ts TourStep.target) ekrandaki hangi öğedir? */
export function findTarget(target) {
  const main = document.getElementById('main-content')
  if (!target || !main) return null
  if (Object.hasOwn(PARTS, target)) return firstShown(document.querySelectorAll(PARTS[target].at))
  const at = target.indexOf(':')
  const name = target.slice(at + 1)
  switch (target.slice(0, at)) {
    case 'field': {
      const field = main.querySelector(`[name="${CSS.escape(name)}"]:not(form[hidden] *)`) ?? main.querySelector(`#${CSS.escape(name)}`)
      const box = field?.closest('.ax-field') ?? field
      return box && shown(box) ? box : null
    }
    case 'mark':
      return firstShown(document.querySelectorAll(`[data-tour="${CSS.escape(name)}"]`))
    case 'text':
      return firstShown([...main.querySelectorAll('a, button, h2, h3, label, summary, th, .ax-section__title')].filter((el) => wordsOf(el) === name).map((el) => el.closest('.ax-section__head') ?? el))
    default:
      return null
  }
}

function pageData() {
  try {
    return JSON.parse(document.getElementById('atlas-tour')?.textContent || 'null')
  } catch {
    return null
  }
}

/** Sayfadan ayrılırken de tamamlanır; yazılamazsa tur ana sayfanın sonraki açılışında yeniden başlar. */
const markSeen = () => fetch('/tours/seen', { method: 'POST', keepalive: true, body: new URLSearchParams({ _csrf: getCsrfToken() }) }).catch(() => {})

const el = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className }, props)
const button = (text, look, onclick) => el('button', `ax-btn ax-btn--${look} ax-btn--sm`, { type: 'button', textContent: text, onclick })

export function installPageTour(Alpine) {
  /** Geri tuşuyla gelen ana sayfa eski veriyle önbellekten açılır; tur orada yinelenmez. */
  let introduced = false
  let open = null // { steps, index, target, root, hole, card, back, frame }
  let timer = null
  let busy = false // kullanıcı bu sayfada işe başladı

  const calm = () => document.documentElement.classList.contains('no-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches

  function draw() {
    if (!open) return
    const { hole, card, steps, index } = open
    if (!open.target?.isConnected) open.target = findTarget(steps[index].target)
    const view = cssViewport()
    const box = open.target && cssRect(open.target)
    const rect = box && {
      left: Math.max(2, box.left - PAD),
      top: Math.max(2, box.top - PAD),
      right: Math.min(view.width - 2, box.right + PAD),
      bottom: Math.min(view.height - 2, box.bottom + PAD),
    }
    const lit = rect && rect.right > rect.left && rect.bottom > rect.top ? { ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top } : null
    const place = placeCard(lit, { width: card.offsetWidth, height: card.offsetHeight }, view)
    const next = JSON.stringify([lit, place])
    if (next !== open.drawn) {
      open.drawn = next
      hole.classList.toggle('is-empty', !lit)
      const { left, top, width, height } = lit ?? { left: view.width / 2, top: view.height / 2, width: 0, height: 0 }
      Object.assign(hole.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
      Object.assign(card.style, { left: `${place.left}px`, top: `${place.top}px` })
    }
    open.frame = requestAnimationFrame(draw)
  }

  function show(index) {
    open.index = index
    const { steps, card } = open
    const step = steps[index]
    const last = index === steps.length - 1
    open.target = findTarget(step.target)
    const r = open.target?.getBoundingClientRect()
    if (r && (r.top < 0 || r.bottom > window.innerHeight)) open.target.scrollIntoView({ block: r.height > window.innerHeight / 2 ? 'start' : 'center', behavior: calm() ? 'auto' : 'smooth' })

    const title = el('h2', 'ax-tour__title', { id: 'ax-tour-title', textContent: step.title })
    const close = el('button', 'ax-btn ax-btn--subtle ax-btn--icon ax-btn--sm', { type: 'button', title: 'Turu kapat', onclick: () => stop(true) })
    close.setAttribute('aria-label', 'Turu kapat')
    close.append(el('i', 'ti ti-x'))
    const head = el('div', 'ax-tour__head')
    head.append(title, close)
    const foot = el('div', 'ax-tour__foot')
    const next = button(last ? __('Bitir') : __('İleri'), 'primary', () => (last ? stop(true) : show(index + 1)))
    foot.append(el('span', 'ax-tour__count', { textContent: `${index + 1} / ${steps.length}` }))
    if (index > 0) foot.append(button(__('Geri'), 'secondary', () => show(index - 1)))
    foot.append(next)
    card.replaceChildren(head, el('p', 'ax-tour__text', { id: 'ax-tour-text', textContent: step.text }), foot)
    next.focus({ preventScroll: true })
  }

  function onKey(event) {
    if (!open) return
    // Sayfanın kısayolları tur açıkken çalışmaz.
    event.stopPropagation()
    const { index, steps, card } = open
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (event.key === 'Escape') stop(true)
    else if (move && steps[index + move]) show(index + move)
    else if (event.key === 'Tab') {
      const stops = [...card.querySelectorAll('button')]
      const at = stops.indexOf(document.activeElement)
      stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus()
    } else if (event.key === 'Enter' || event.key === ' ') return
    event.preventDefault()
  }

  /** `done`: kullanıcı bitirdi ya da kapattı; odak turdan önceki yerine döner. */
  function stop(done = false) {
    if (!open) return
    const { root, frame, back } = open
    open = null
    cancelAnimationFrame(frame)
    root.remove()
    document.removeEventListener('keydown', onKey, true)
    if (done && back?.isConnected) back.focus({ preventScroll: true })
  }

  function start() {
    const data = pageData()
    if (!data || open) return
    clearTimeout(timer)
    // Adı kutuda yazılan sayfada (tasarımcılar) başlık boştur; işlem bölmesindeki sekme kullanılır.
    const heading = [...document.querySelectorAll('#main-content h1, #main-content .ax-apane__tab[aria-current]')].map(wordsOf).find(Boolean)
    const steps = tourSteps(data, { find: findTarget, heading })
    const root = el('div', 'ax-tour')
    const hole = el('div', 'ax-tour__hole')
    const card = el('div', 'ax-tour__card')
    for (const [name, value] of Object.entries({ role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ax-tour-title', 'aria-describedby': 'ax-tour-text' })) card.setAttribute(name, value)
    root.append(hole, card)
    document.documentElement.append(root)
    open = { steps, root, hole, card, back: document.activeElement }
    document.addEventListener('keydown', onKey, true)
    show(0)
    draw()
  }

  const waiting = () => busy || document.hidden || firstShown(document.querySelectorAll('.ax-dialog-wrap, .ax-pageform, dialog[open]'))

  Alpine.store('tour', { start })

  document.addEventListener('turbo:load', () => {
    stop()
    clearTimeout(timer)
    busy = false
    const data = pageData()
    if (!data) return
    if (window.location.hash === '#tour') {
      // Yenilemede tur bir daha başlamasın.
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      timer = setTimeout(start, 200)
    } else if (data.auto && !introduced) {
      timer = setTimeout(() => {
        if (waiting()) return
        introduced = true
        void markSeen()
        start()
      }, SETTLE_MS)
    }
  })
  for (const type of ['pointerdown', 'keydown', 'input']) document.addEventListener(type, () => (busy = true), true)
  document.addEventListener('turbo:before-render', () => stop())
  window.addEventListener('pagehide', () => stop())
}
