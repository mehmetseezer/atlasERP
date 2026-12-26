/**
 * Tablo yerleşimi: başlık satırı sayfa kaydırılınca işlem bölmesinin altında sabit kalır.
 *
 * `position: sticky` yatay kaydırma kabının içinde çalışmaz; bu yüzden kap yalnızca tablo sığmadığında
 * kaydırılır (`is-wide`). O durumda başlık yerine ilk sütun sabitlenir.
 */
let observer

function measure(scroll) {
  const table = scroll.querySelector('table')
  if (table && scroll.clientWidth) scroll.classList.toggle('is-wide', table.scrollWidth > scroll.clientWidth + 1)
}

function connect() {
  observer?.disconnect()
  const main = document.getElementById('main-content')
  if (!main) return
  const pane = main.querySelector('.ax-apane')
  observer = new ResizeObserver((entries) => {
    for (const { target } of entries)
      if (target === pane) main.style.setProperty('--ax-apane-h', `${pane.offsetHeight}px`)
      else measure(target.closest('.ax-grid__scroll'))
  })
  if (pane) observer.observe(pane)
  for (const scroll of main.querySelectorAll('.ax-grid__scroll')) {
    observer.observe(scroll)
    const table = scroll.querySelector('table')
    if (table) observer.observe(table)
  }
}

export function installGridLayout() {
  for (const event of ['turbo:load', 'turbo:render']) document.addEventListener(event, connect)
}
