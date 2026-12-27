/** Memnuniyet anketi: müşteri anket e-postasını puanıyla yanıtlar (Modül Kitapçığı helpdesk, kural 9). */
import { __ } from '@atlas/kernel'

export const surveyText = (number: string): string =>
  __('{number} numaralı talebinizde aldığınız hizmeti 1 ile 5 arasında puanlar mısınız? Bu e-postayı, ilk satıra yalnızca puanınızı yazarak yanıtlayın (1: çok kötü, 5: çok iyi). İsterseniz alt satırlara yorumunuzu ekleyin.', { number })

const SCORE = /^(?:puan(?:ım)?\s*:?\s*)?([1-5])(?:\s*\/\s*5)?(?:\s*(?:puan|yıldız))?\s*[.!]?$/iu
/** Alıntılanan eski iletinin başladığı satır */
const QUOTE = /^(>|-{3,}|_{5,}|(from|kimden|gönderen)\s*:|.*(yazdı|wrote|şunu yazdı)\s*:\s*$)/iu

export interface SurveyAnswer {
  readonly score: number
  readonly comment: string
}
/** İlk dolu satır tek başına puansa yanıt sayılır; değilse ileti olağan yazışmadır. */
export function surveyAnswer(text: string): SurveyAnswer | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  const first = lines.findIndex(Boolean)
  const score = SCORE.exec(lines[first] ?? '')?.[1]
  if (!score) return null
  const rest = lines.slice(first + 1)
  const quote = rest.findIndex((l) => QUOTE.test(l))
  return { score: Number(score), comment: (quote < 0 ? rest : rest.slice(0, quote)).join('\n').trim().slice(0, 2000) }
}
