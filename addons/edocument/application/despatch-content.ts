/** e-İrsaliyenin güncel içeriği ve iletileceği adres; belge yaşam döngüsü ve gönderim işi kullanır. */
import { NotFoundError, __, sourceText } from '@atlas/kernel'
import type { DocumentFixDto, TaxpayerInfo } from '../contracts/index.ts'
import { VIRTUAL_RECEIVER_VKN, despatchIssues, type UblDespatch } from '../domain/despatch.ts'
import { partyIssues } from '../domain/ubl-party.ts'
import type { EDocumentDeps } from './deps.ts'
import { inArea, receiverParty } from './plan.ts'
import type { DespatchSource } from './ports/targets.ts'
import type { DocumentRow } from './rows.ts'
import { loadSettings, senderIssues, senderParty } from './settings.ts'

/** e-İrsaliyenin iletileceği adres; içinde her zaman gerçek alıcı yazar. */
export function despatchRoute(receiverVkn: string, despatch: TaxpayerInfo['despatch'], date: string): { vkn: string; alias: string } {
  const isUser = !!despatch?.isUser && (!despatch.since || despatch.since <= date)
  return isUser ? { vkn: receiverVkn, alias: despatch.aliases[0] ?? '' } : { vkn: VIRTUAL_RECEIVER_VKN, alias: '' }
}

/** Belgenin güncel verisi; `fixes` doluysa gönderilemez. */
export async function despatchContent(deps: EDocumentDeps, doc: DocumentRow, t: DespatchSource): Promise<{ data: UblDespatch; fixes: DocumentFixDto[] }> {
  const supplier = await senderParty(deps, await loadSettings(deps))
  const receiver = await deps.receivers.get(doc.partner_id)
  if (!receiver) throw new NotFoundError(sourceText('Alıcı carisi bulunamadı.'))
  const data: UblDespatch = {
    number: doc.document_no,
    uuid: doc.uuid,
    issueDate: doc.issue_date,
    issueTime: doc.issue_time,
    despatchDate: doc.issue_date,
    despatchTime: doc.issue_time,
    notes: [
      sourceText('Sevk no: {number}', { number: t.number }),
      ...(t.sourceNo ? [sourceText('Sipariş no: {sourceNo}', { sourceNo: t.sourceNo })] : []),
      ...t.notes.split(/\r?\n/).filter((n) => n.trim()),
    ],
    supplier,
    customer: receiverParty(receiver),
    deliveryAddress: t.deliveryAddress.trim(),
    plate: t.plate,
    trailer: t.trailer,
    driver: t.driver,
    carrier: t.carrier,
    lines: t.lines,
  }
  const receiverIssues = partyIssues(__('Alıcı'), data.customer)
  return {
    data,
    fixes: [
      ...inArea('company', senderIssues(supplier)),
      ...inArea('receiver', receiverIssues),
      ...inArea('source', despatchIssues(data).filter((issue) => !receiverIssues.includes(issue))),
    ],
  }
}
