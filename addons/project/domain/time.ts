/** Zaman kaydı hesabı: tarih, hafta ve kayıt birimi. */
import { Quantity } from '@atlas/kernel'

const DAY = 86_400_000
const HOUR = 'HUR'
const SCALE = 4
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const addDays = (date: string, by: number): string => iso(Date.parse(date) + by * DAY)
/** Takvimde olan gün: 2026-02-31 geçmez. */
export const isDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && iso(Date.parse(value)) === value
/** Haftanın pazartesisi */
export const mondayOf = (date: string): string => addDays(date, -((new Date(date).getUTCDay() + 6) % 7))
export const weekDays = (monday: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(monday, i))

export const hours = (text: string): Quantity => Quantity.parse(text, HOUR, SCALE)
export const sumHours = (values: readonly string[]): Quantity => values.reduce((total, v) => total.add(hours(v)), hours('0'))
/** "8.0000" yerine "8", "1.5000" yerine "1.5" */
export const hoursText = (q: Quantity): string => q.toDecimalString().replace(/\.?0+$/, '') || '0'

/** Süre, kayıt biriminin (dakika) katı mı: 15 dakikada 0,25 saat geçer, 0,3 saat geçmez. */
export const fitsUnit = (q: Quantity, minutes: number): boolean => (BigInt(q.value) * 60n) % (BigInt(minutes) * 10n ** BigInt(SCALE)) === 0n
