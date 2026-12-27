/** E-postanın bilete eşlenmesi: konu numarası ve başlık (Modül Kitapçığı helpdesk, kabul 4). */
import { __ } from '@atlas/kernel'

export const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/

const REPLY = /^\s*(re|yn|ynt|yanıt|cevap|aw|sv)\s*(\[\d+\])?\s*:\s*/iu
const FORWARD = /^\s*(fw|fwd|i̇lt|ilt|wg)\s*:\s*/iu

export const isReply = (subject: string): boolean => REPLY.test(subject)

/** Yanıt ve iletme önekleri ile bilet numarası atılmış başlık; karşılaştırma için küçük harfe çevrilir. */
export function bareSubject(subject: string): string {
  let text = subject.replace(/\[[^\]\s]{3,40}\]/g, ' ')
  while (REPLY.test(text) || FORWARD.test(text)) text = text.replace(REPLY, '').replace(FORWARD, '')
  return text.replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr')
}

/** Başlıktaki köşeli ayraçlı bilet numaraları: "Re: Yazıcı [DST-2026-00012]" */
export const numbersIn = (subject: string): string[] => [...subject.matchAll(/\[([^\]\s]{3,40})\]/g)].map((m) => m[1]!)

export const replySubject = (subject: string, number: string): string => __('Re: {subject} [{number}]', { subject, number })

/** Şablondaki alanlar: {musteri}, {bilet}, {konu}. Bilinmeyen alan olduğu gibi kalır. */
export function fillTemplate(body: string, values: { readonly musteri: string; readonly bilet: string; readonly konu: string }): string {
  return body.replace(/\{(musteri|bilet|konu)\}/g, (_all, key: keyof typeof values) => values[key])
}
