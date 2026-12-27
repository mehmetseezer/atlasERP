/**
 * Telefon kamerasıyla barkod okutma. Tarayıcının kendi BarcodeDetector'ı kullanılır (Chrome/Android); olmayan
 * tarayıcıda düğme görünmez, el terminali okuyucusu ya da elle giriş kullanılır.
 */
import { __ } from '../lib/i18n.js'
export const cameraSupported = () => 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia

/** Kamerayı tam ekran açar; ilk okunan kodda kapanır ve kodu döner, vazgeçilirse null. */
export async function scanWithCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
  const box = document.createElement('dialog')
  box.setAttribute('aria-label', 'Kamerayla okut')
  box.style.cssText = 'border:0;padding:0;margin:auto;background:#000;max-width:100vw;max-height:100dvh'
  const video = Object.assign(document.createElement('video'), { srcObject: stream, playsInline: true, muted: true })
  video.style.cssText = 'display:block;max-width:100vw;max-height:calc(100dvh - 56px)'
  const close = Object.assign(document.createElement('button'), { type: 'button', className: 'ax-btn ax-btn--lg', textContent: __('Vazgeç') })
  close.style.cssText = 'width:100%'
  box.append(video, close)
  document.body.append(box)
  box.showModal()
  try {
    await video.play()
    const detector = new window.BarcodeDetector()
    let open = true
    close.addEventListener('click', () => (open = false))
    box.addEventListener('close', () => (open = false))
    while (open) {
      const [hit] = await detector.detect(video)
      if (hit?.rawValue) return hit.rawValue
      await new Promise((done) => setTimeout(done, 200))
    }
    return null
  } finally {
    for (const track of stream.getTracks()) track.stop()
    box.remove()
  }
}
