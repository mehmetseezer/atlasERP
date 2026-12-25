/**
 * Tasarlanan sayfada öğelerin betikleri. Dosya modülün kaynak kodundadır (resources/pages/<sayfa>.js, ADR-0016) ve
 * `{ öğe adı: async (el, signal) => … }` verir. `signal` sayfadan çıkınca kesilir; bir öğenin hatası öbürlerini durdurmaz.
 */
let leaving

export function stopPageScripts() {
  leaving?.abort()
  leaving = undefined
}

export async function runPageScripts(host, load) {
  stopPageScripts()
  if (!host) return
  leaving = new AbortController()
  const { signal } = leaving
  let scripts
  try {
    scripts = (await load(host.dataset.pageScript)).default
  } catch (error) {
    console.error('Sayfa betiği yüklenemedi.', error)
    return
  }
  if (signal.aborted) return
  await Promise.all(
    Object.entries(scripts).map(async ([name, run]) => {
      // Görme izni olmayan kullanıcıda öğe sayfada yoktur.
      const el = host.querySelector(`[data-el="${name}"]`)
      if (!el) return
      try {
        await run(el, signal)
      } catch (error) {
        if (!signal.aborted) console.error(`"${name}" öğesinin betiği hata verdi.`, error)
      }
    })
  )
}

export function installPageScripts() {
  document.addEventListener('turbo:load', () => {
    const host = document.querySelector('[data-page-script]')
    // Betiğin değiştirdiği sayfa önbellekten açılıp yeniden değiştirilmesin.
    if (host && !document.querySelector('meta[name="turbo-cache-control"]')) document.head.append(Object.assign(document.createElement('meta'), { name: 'turbo-cache-control', content: 'no-cache' }))
    runPageScripts(host, (src) => import(/* @vite-ignore */ src))
  })
  document.addEventListener('turbo:before-render', stopPageScripts)
}
