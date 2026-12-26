/**
 * "Kaydedildi" bildirimi. Sunucu kayıttan sonra sayfaya ?saved=1 (ya da deleted, voided, ran) ile döner ve
 * başarı şeridi çizer. Şerit içeriği aşağı itmesin diye köşe bildirimine taşınır; parametre adresten
 * silinir, böylece yenilenen ya da paylaşılan sayfa aynı bildirimi yeniden göstermez.
 */
const FLAGS = ['saved', 'deleted', 'voided', 'ran']

/** Bildirim parametreleri çıkarılmış adres; yoksa null. */
export function withoutNotice(href) {
  const url = new URL(href)
  const found = FLAGS.filter((flag) => url.searchParams.has(flag))
  if (!found.length) return null
  for (const flag of found) url.searchParams.delete(flag)
  return url.pathname + url.search + url.hash
}

export function installNotices(Alpine) {
  const move = () => {
    const next = withoutNotice(window.location.href)
    if (next === null) return
    const bar = document.querySelector('#main-content .ax-msgbar--success.ax-msgbar--single')
    // Bağlantı içeren şerit (ör. oluşan belgeye git) yerinde kalır.
    if (!bar || bar.querySelector('a, button')) return
    const message = bar.textContent.replace(/\s+/g, ' ').trim()
    // Şeridin altına konan boşluk da kalkar.
    const spacer = bar.nextElementSibling
    if (spacer?.style.height && !spacer.childElementCount) spacer.remove()
    bar.remove()
    Alpine.store('toasts').add({ type: 'success', message })
    window.history.replaceState(window.history.state, '', next)
  }
  document.addEventListener('turbo:load', move)
  document.addEventListener('turbo:render', move)
}
