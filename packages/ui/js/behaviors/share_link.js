/**
 * [data-atlas-share] — işlem bölmesindeki Paylaş: açık sayfanın bağlantısını panoya kopyalar.
 */
async function copy(text) {
  // navigator.clipboard yalnızca HTTPS/localhost'ta vardır; yerel ağda http ile açılınca yedek yol gerekir.
  if (navigator.clipboard) {
    try {
      return await navigator.clipboard.writeText(text)
    } catch {
      // İzin verilmedi: yedek yolla denenir.
    }
  }
  const area = document.createElement('textarea')
  area.value = text
  area.style.cssText = 'position:fixed;opacity:0'
  document.body.appendChild(area)
  area.select()
  const ok = document.execCommand('copy')
  area.remove()
  if (!ok) throw new Error('copy')
}

export function installShareLink() {
  document.addEventListener('click', async (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-atlas-share]')) return
    try {
      await copy(window.location.href)
      window.Atlas.toast.success('Sayfanın bağlantısı panoya kopyalandı.', 'Bağlantı kopyalandı')
    } catch {
      window.Atlas.toast.error('Bağlantıyı adres çubuğundan kopyalayabilirsiniz.', 'Bağlantı kopyalanamadı')
    }
  })
}
