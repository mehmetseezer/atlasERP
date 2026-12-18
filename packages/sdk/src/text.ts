/**
 * Türkçe arama için harf katlama: büyük/küçük harf ve noktalı/noktasız i farkı yok sayılır
 * ("TSHIRT" = "tshirt", "IŞIK" = "ışık" = "isik"). Kullanıcı aramasında her iki taraf katlanır.
 */
export const foldTr = (text: string): string => text.toLocaleLowerCase('tr').replace(/ı/g, 'i')
