/** Transfer emri durum makinesi (Modül Kitapçığı stock, "Durum makinesi"). */
export type TransferType = 'receipt' | 'delivery' | 'internal' | 'return_in' | 'return_out'
export type TransferStatus = 'draft' | 'waiting' | 'ready' | 'done' | 'cancelled'

export const TRANSFER_TYPES: readonly TransferType[] = ['receipt', 'delivery', 'internal', 'return_in', 'return_out']

/** Hangi durumda hangi komut çalışır. */
export const TRANSFER_ACTIONS = {
  update: ['draft'],
  confirm: ['draft'],
  check: ['waiting', 'ready'],
  validate: ['waiting', 'ready'],
  cancel: ['draft', 'waiting', 'ready'],
  return: ['done'],
} as const satisfies Record<string, readonly TransferStatus[]>

export const canDo = (action: keyof typeof TRANSFER_ACTIONS, status: TransferStatus) =>
  (TRANSFER_ACTIONS[action] as readonly TransferStatus[]).includes(status)

/** İade belgesinin türü: sevk → müşteri iadesi, kabul → tedarikçiye iade. */
export const RETURN_TYPE: Record<TransferType, TransferType> = {
  delivery: 'return_in',
  receipt: 'return_out',
  return_in: 'return_out',
  return_out: 'return_in',
  internal: 'internal',
}

/** Türe göre varsayılan karşı taraf (sanal lokasyon anahtarı) ve depo tarafı. */
export const FLOW: Record<TransferType, { from: 'stock' | 'supplier' | 'customer'; to: 'stock' | 'supplier' | 'customer' | 'pick' }> = {
  receipt: { from: 'supplier', to: 'stock' },
  delivery: { from: 'stock', to: 'customer' },
  internal: { from: 'stock', to: 'pick' },
  return_in: { from: 'customer', to: 'stock' },
  return_out: { from: 'stock', to: 'supplier' },
}

export const SEQUENCE_OF: Record<TransferType, 'receipt' | 'delivery' | 'internal' | 'return'> = {
  receipt: 'receipt',
  delivery: 'delivery',
  internal: 'internal',
  return_in: 'return',
  return_out: 'return',
}
