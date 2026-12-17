/**
 * VKN ve TCKN doğrulaması (Base iş kuralı 3). Algoritmalar GİB ve NVİ'nin
 * yayımladığı kontrol hanesi hesaplarıdır.
 */

/** 10 haneli Vergi Kimlik Numarası. */
export function isValidVkn(value: string): boolean {
  if (!/^\d{10}$/.test(value)) return false;
  const d = [...value].map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const t = (d[i]! + 9 - i) % 10;
    if (t === 0) continue;
    const p = (t * 2 ** (9 - i)) % 9;
    sum += p === 0 ? 9 : p;
  }
  return (10 - (sum % 10)) % 10 === d[9];
}

/** 11 haneli T.C. Kimlik Numarası (şahıs şirketi). */
export function isValidTckn(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const d = [...value].map(Number);
  const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const even = d[1]! + d[3]! + d[5]! + d[7]!;
  const d10 = (((odd * 7 - even) % 10) + 10) % 10;
  const d11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return d[9] === d10 && d[10] === d11;
}

/** Boş geçilebilir; doluysa 10 hane VKN ya da 11 hane TCKN olmalı. */
export function taxNumberIssue(value: string): string | undefined {
  if (value === "") return undefined;
  if (value.length === 10)
    return isValidVkn(value) ? undefined : "geçerli bir VKN değil";
  if (value.length === 11)
    return isValidTckn(value) ? undefined : "geçerli bir TCKN değil";
  return "10 haneli VKN ya da 11 haneli TCKN olmalı";
}
