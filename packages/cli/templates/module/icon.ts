/**
 * Modülün icon.svg dosyası: katlanan ve kesişen yüzeylerden oluşan soyut ikon (addons/README.md
 * "Modül ikonu"). Biçim ve renk seçilir; seçilmezse modül kimliğinden belirlenir, yani aynı kimlik
 * her üretimde aynı ikonu verir. Çıktı sonradan elle değiştirilebilir.
 */
type Tone = 0 | 1 | 2 | 3
/** Yol, geçişin iki tonu, geçişin başı ve sonu, köşeler yuvarlatılsın mı. */
type Face = readonly [path: string, from: Tone, to: Tone, line: readonly [number, number, number, number], round?: boolean]

export const ICON_SHAPES = {
  leaves: {
    label: 'Yapraklar',
    faces: [
      ['M5 5h13a13 13 0 0 1 13 13v13H18A13 13 0 0 1 5 18z', 0, 1, [5, 5, 31, 31]],
      ['M43 43H30a13 13 0 0 1-13-13V17h13a13 13 0 0 1 13 13z', 1, 3, [19, 17, 43, 43]],
      ['M17 17h1a13 13 0 0 1 13 13v1h-1a13 13 0 0 1-13-13z', 0, 0, [17, 17, 31, 31]],
    ],
  },
  fan: {
    label: 'Yelpaze',
    faces: [
      ['M8 41L6 9L20 9z', 2, 3, [6, 9, 10, 41], true],
      ['M8 41L20 9L38 18z', 1, 2, [32, 12, 8, 41], true],
      ['M8 41L38 18L42 41z', 0, 1, [42, 24, 10, 41], true],
    ],
  },
  prism: {
    label: 'Prizma',
    faces: [
      ['M24 6L24 30L6 40z', 0, 1, [20, 8, 8, 40], true],
      ['M24 6L42 40L24 30z', 2, 3, [24, 8, 42, 40], true],
      ['M6 40L24 30L42 40z', 1, 2, [8, 40, 40, 40], true],
    ],
  },
  ring: {
    label: 'Halka',
    faces: [
      ['M24 4a20 20 0 0 1 0 40V33a9 9 0 0 0 0-18z', 1, 3, [28, 4, 36, 44]],
      ['M24 44A20 20 0 0 1 4 24h11a9 9 0 0 0 9 9z', 0, 1, [4, 24, 24, 44]],
      ['M8 6h16v14H12a4 4 0 0 1-4-4z', 0, 1, [8, 6, 24, 20]],
    ],
  },
  steps: {
    label: 'Basamaklar',
    faces: [
      ['M6 30L18 30L18 42L6 42z', 0, 1, [6, 30, 18, 42], true],
      ['M18 18L30 18L30 42L18 42z', 1, 2, [18, 18, 30, 42], true],
      ['M30 6L42 6L42 42L30 42z', 2, 3, [30, 6, 42, 42], true],
      ['M18 18L30 6L30 18z', 0, 0, [18, 18, 30, 6], true],
    ],
  },
  chevrons: {
    label: 'Oklar',
    faces: [
      ['M6 7L18 7L30 24L18 41L6 41L18 24z', 0, 1, [6, 7, 26, 40], true],
      ['M24 7L31 7L43 24L31 41L24 41L35 24z', 2, 3, [26, 7, 40, 40], true],
    ],
  },
  arches: {
    label: 'Kemerler',
    faces: [
      ['M4 41V25a18 18 0 0 1 18-18v34z', 0, 1, [4, 38, 22, 8]],
      ['M22 7a22 22 0 0 1 22 22v12H22z', 1, 2, [22, 8, 44, 40]],
      ['M14 41a13 13 0 0 1 26 0z', 3, 2, [14, 40, 40, 30]],
    ],
  },
  knot: {
    label: 'Düğüm',
    faces: [
      ['M24 5L43 24L33 24L24 15L15 24L5 24z', 0, 1, [6, 22, 40, 14], true],
      ['M24 43L5 24L15 24L24 33L33 24L43 24z', 2, 3, [42, 26, 8, 34], true],
      ['M24 19L29 24L24 29L19 24z', 0, 1, [24, 19, 24, 29], true],
    ],
  },
} as const satisfies Record<string, { label: string; faces: readonly Face[] }>

/** Açıktan koyuya dört ton. */
export const ICON_COLORS = {
  blue: { label: 'Mavi', tones: ['#8ab8ff', '#3f7cf4', '#2a3fc9', '#1b1f7d'] },
  teal: { label: 'Turkuaz', tones: ['#7ff0d3', '#16b8a6', '#0a7d7a', '#064a4d'] },
  orange: { label: 'Turuncu', tones: ['#ffd27a', '#fb8f24', '#d4500f', '#7f2608'] },
  purple: { label: 'Mor', tones: ['#e2b5ff', '#a855f0', '#6a22c4', '#3c0f85'] },
  green: { label: 'Yeşil', tones: ['#c5f27c', '#4fc25a', '#16854a', '#084f33'] },
  pink: { label: 'Pembe', tones: ['#ffb0c0', '#f0487f', '#b0185f', '#670a42'] },
  cyan: { label: 'Camgöbeği', tones: ['#7be3ff', '#1aa0ea', '#0a4f9e', '#0b2f6b'] },
  red: { label: 'Kırmızı', tones: ['#ffb3a1', '#f2543d', '#b91c1c', '#6b0f14'] },
  yellow: { label: 'Sarı', tones: ['#fff0a0', '#facc2e', '#d68c0a', '#855000'] },
  slate: { label: 'Gri', tones: ['#c3d3e2', '#7d97b0', '#46607a', '#22364a'] },
} as const satisfies Record<string, { label: string; tones: readonly [string, string, string, string] }>

export type IconShape = keyof typeof ICON_SHAPES
export type IconColor = keyof typeof ICON_COLORS

export const isIconShape = (v: string): v is IconShape => Object.hasOwn(ICON_SHAPES, v)
export const isIconColor = (v: string): v is IconColor => Object.hasOwn(ICON_COLORS, v)

/** Kimlikten sabit seçim. */
export function defaultIcon(id: string): { shape: IconShape; color: IconColor } {
  let hash = 0
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  const shapes = Object.keys(ICON_SHAPES) as IconShape[]
  const colors = Object.keys(ICON_COLORS) as IconColor[]
  return { shape: shapes[hash % shapes.length]!, color: colors[Math.floor(hash / shapes.length) % colors.length]! }
}

export function moduleIcon(shape: IconShape, color: IconColor): string {
  const { tones } = ICON_COLORS[color]
  const faces: readonly Face[] = ICON_SHAPES[shape].faces
  const id = (i: number) => String.fromCharCode(97 + i)
  const defs = faces.map(
    ([, from, to, [x1, y1, x2, y2]], i) =>
      `    <linearGradient id="${id(i)}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop stop-color="${tones[from]}"/><stop offset="1" stop-color="${tones[to]}"/></linearGradient>`
  )
  const paths = faces.map(([path, , , , round], i) => {
    const edge = round ? ` stroke="url(#${id(i)})" stroke-width="2.4" stroke-linejoin="round"` : ''
    return `  <path d="${path}" fill="url(#${id(i)})"${edge}/>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none">
  <defs>
${defs.join('\n')}
  </defs>
${paths.join('\n')}
</svg>
`
}
