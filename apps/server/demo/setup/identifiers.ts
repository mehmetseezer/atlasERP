/** Uydurma ama kontrol hanesi doğru kimlik numaraları: sıra numarasından üretilir, gerçek kişi ya da şirkete ait değildir. */
export function demoVkn(serial: number): string {
  const digits = String(100_000_000 + serial)
  let sum = 0
  for (let i = 0; i < 9; i++) {
    const t = (Number(digits[i]) + 9 - i) % 10
    if (t !== 0) sum += (t * 2 ** (9 - i)) % 9 || 9
  }
  return `${digits}${(10 - (sum % 10)) % 10}`
}

export function demoTckn(serial: number): string {
  const digits = [...String(100_000_000 + serial)].map(Number)
  const odd = digits.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0)
  const even = digits.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0)
  const tenth = (((odd * 7 - even) % 10) + 10) % 10
  return `${digits.join('')}${tenth}${(odd + even + tenth) % 10}`
}

/** Banka kodu 00000 hiçbir bankaya ait değildir. */
export function demoIban(serial: number): string {
  const account = `00000${'0'}${String(serial).padStart(16, '0')}`
  // Ülke kodu (T=29, R=27) ve "00" sona taşınıp mod 97 alınır
  const remainder = [...`${account}292700`].reduce((acc, d) => (acc * 10 + Number(d)) % 97, 0)
  return `TR${String(98 - remainder).padStart(2, '0')}${account}`
}
