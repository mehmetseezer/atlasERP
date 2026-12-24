/** UBL-TR şema doğrulaması; boş dizi belge geçerli demektir. */
export type ValidateXml = (xml: string) => Promise<string[]>
