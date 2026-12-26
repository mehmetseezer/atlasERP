/** İkmal önerisi miktarı (iş kuralı 12): (en çok − beklenen), sipariş katına yukarı yuvarlanır. Miktarlar ölçek 3. */
export function suggestQty(projected: bigint, min: bigint, max: bigint, multiple: bigint): bigint {
  if (projected >= min) return 0n
  const need = max - projected
  if (need <= 0n) return 0n
  return multiple > 0n ? ((need + multiple - 1n) / multiple) * multiple : need
}
