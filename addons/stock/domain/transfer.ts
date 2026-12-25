/** Transfer emri durum makinesi (Modül Kitapçığı stock, "Durum makinesi"). */
export type TransferType = 'receipt' | 'delivery' | 'internal' | 'return_in' | 'return_out' | 'production_in' | 'production_out'
export type TransferStatus = 'draft' | 'waiting' | 'ready' | 'done' | 'cancelled'

export const TRANSFER_TYPES: readonly TransferType[] = ['receipt', 'delivery', 'internal', 'return_in', 'return_out', 'production_in', 'production_out']
/** İş emrinin hareketleri: elle açılmaz, iade edilmez; düzeltmesi iş emrindedir. */
export const isProduction = (type: TransferType) => type === 'production_in' || type === 'production_out'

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
  production_in: 'production_out',
  production_out: 'production_in',
}

/** Türe göre varsayılan karşı taraf (sanal lokasyon anahtarı) ve depo tarafı. */
export const FLOW: Record<TransferType, { from: 'stock' | 'supplier' | 'customer' | 'production'; to: 'stock' | 'supplier' | 'customer' | 'production' | 'pick' }> = {
  receipt: { from: 'supplier', to: 'stock' },
  delivery: { from: 'stock', to: 'customer' },
  internal: { from: 'stock', to: 'pick' },
  return_in: { from: 'customer', to: 'stock' },
  return_out: { from: 'stock', to: 'supplier' },
  production_in: { from: 'production', to: 'stock' },
  production_out: { from: 'stock', to: 'production' },
}

export const SEQUENCE_OF: Record<TransferType, 'receipt' | 'delivery' | 'internal' | 'return' | 'production'> = {
  receipt: 'receipt',
  delivery: 'delivery',
  internal: 'internal',
  return_in: 'return',
  return_out: 'return',
  production_in: 'production',
  production_out: 'production',
}
