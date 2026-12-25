/** "34 abc 123" → "34ABC123": plakalar boşluksuz ve büyük harfle saklanır, ekstre de böyle eşleşir. */
export const normalizePlate = (plate: string): string => plate.trim().toLocaleUpperCase('en').replace(/[^A-Z0-9]/g, '')
