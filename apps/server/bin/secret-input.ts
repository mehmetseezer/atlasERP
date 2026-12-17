/**
 * Konsol komutları için gizli girdi (parola, sır değeri).
 *
 * - Etkileşimli terminalde tek satır okunur ve yazılanlar ekranda gösterilmez; Enter ile biter.
 *   Eskiden girdi dosya sonuna (EOF) kadar okunuyordu; Windows'ta komut Enter'dan sonra
 *   Ctrl+Z gelene kadar bekliyordu.
 * - Girdi borudan geliyorsa (`echo ... | node bin/console.ts ...`, CI, betikler) tamamı okunur,
 *   sondaki satır sonu atılır.
 */

export interface LineState {
  value: string
  done: boolean
  cancelled: boolean
}

// ESC [ ... harf (ok tuşları, Home/End, Delete vb.) ve ESC O harf (bazı terminallerde F1–F4).
// Terminal kaçış dizilerini ayıklamak için ESC denetim karakteri bilerek eşleşir.
// eslint-disable-next-line no-control-regex
const ESCAPE_SEQUENCE = /\u001b(?:\[[0-9;?]*[A-Za-z~]|O[A-Za-z])/g

/** Ham moddaki tuş girdisini satıra uygular. Saf fonksiyon: terminal olmadan test edilebilir. */
export function applyKeys(value: string, input: string): LineState {
  let next = value
  for (const ch of input.replace(ESCAPE_SEQUENCE, '')) {
    if (ch === '\r' || ch === '\n' || ch === '\u0004') return { value: next, done: true, cancelled: false }
    if (ch === '\u0003') return { value: '', done: true, cancelled: true }
    if (ch === '\u007f' || ch === '\b') {
      next = Array.from(next).slice(0, -1).join('')
      continue
    }
    if (ch >= ' ') next += ch
  }
  return { value: next, done: false, cancelled: false }
}

async function readPiped(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks)
    .toString('utf8')
    .replace(/\r?\n$/, '')
}

function readHiddenLine(label: string): Promise<string> {
  const stdin = process.stdin
  return new Promise((resolve, reject) => {
    let value = ''
    const finish = (error?: Error) => {
      stdin.off('data', onData)
      stdin.setRawMode(false)
      stdin.pause()
      process.stderr.write('\n')
      if (error) reject(error)
      else resolve(value)
    }
    const onData = (input: string) => {
      const state = applyKeys(value, input)
      value = state.value
      if (state.cancelled) finish(new Error('iptal edildi'))
      else if (state.done) finish()
    }
    // Önce ham mod, sonra istem: istem görüldükten sonra yazılan hiçbir şey terminalde yankılanmaz.
    stdin.setEncoding('utf8')
    stdin.setRawMode(true)
    stdin.on('data', onData)
    stdin.resume()
    process.stderr.write(`${label}: `)
  })
}

/**
 * Gizli değeri okur. `confirm` verilirse terminalde değer iki kez sorulur ve eşleşmesi beklenir
 * (girdi gizli olduğu için yazım hatası fark edilmez). Borudan gelen girdide tek okuma yapılır.
 */
export async function readSecret(label: string, options: { confirm?: boolean } = {}): Promise<string> {
  if (!process.stdin.isTTY) return readPiped()
  const value = await readHiddenLine(label)
  if (options.confirm) {
    const again = await readHiddenLine(`${label} (tekrar)`)
    if (again !== value) throw new Error('girilen değerler eşleşmiyor')
  }
  return value
}
