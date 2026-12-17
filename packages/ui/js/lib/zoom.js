/**
 * Sabit ekran ölçeği (masaüstünde CSS zoom 0.9) ile koordinat düzeltmesi.
 *
 * Kökte `zoom` varken getBoundingClientRect ve innerWidth/innerHeight görsel piksel döner,
 * position:fixed bir panelin top/left değerleri ise zoom ile tekrar çarpılır. Konum hesaplayan
 * bileşenler bu yardımcıları kullanır; zoom 1 iken değerler değişmez.
 */
export function rootZoom() {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

/** Elemanın dikdörtgeni, kök zoom'una göre CSS pikseline çevrilmiş halde. */
export function cssRect(el) {
  const r = el.getBoundingClientRect();
  const z = rootZoom();
  if (z === 1) return r;
  return {
    top: r.top / z,
    bottom: r.bottom / z,
    left: r.left / z,
    right: r.right / z,
    width: r.width / z,
    height: r.height / z,
  };
}

/** Pencere boyutu, kök zoom'una göre CSS pikseli. */
export function cssViewport() {
  const z = rootZoom();
  return { width: window.innerWidth / z, height: window.innerHeight / z };
}
