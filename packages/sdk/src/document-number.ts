/**
 * Belge numarası onayda verilir (Modül Kitapçığı 03 "Numara serileri"): silinen ya da iptal edilen
 * taslak seride boşluk bırakmaz. Taslak, listede ayırt edilsin diye kimliğinin sonuyla gösterilir.
 */
import { sourceText } from '@atlas/kernel'

const PREFIX = `${sourceText('Taslak')} `

export const draftNumber = (id: string): string => `${PREFIX}${id.slice(-6)}`

/** Belgenin numarasını döner; henüz taslak adı taşıyorsa seriden yeni numara alır. */
export const issueNumber = async (current: string, next: () => Promise<string>): Promise<string> =>
  current.startsWith(PREFIX) ? next() : current
