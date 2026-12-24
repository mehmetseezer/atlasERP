/** Belgeyi GİB'in UBL-TR şemasıyla doğrular (iş kuralı 6). libxml2'nin WebAssembly derlemesi, ayrı iş parçacığında çalışır. */
import { readFile, readdir } from 'node:fs/promises'
import { validateXML } from 'xmllint-wasm'
import type { ValidateXml } from '../../application/ports/validator.ts'

const ROOT = 'UBL-Invoice-2.1.xsd'
type SchemaFile = { fileName: string; contents: string }
let schemas: Promise<SchemaFile[]> | undefined

async function load(): Promise<SchemaFile[]> {
  const dir = new URL('./xsd/', import.meta.url)
  const names = (await readdir(dir)).filter((n) => n.endsWith('.xsd'))
  return Promise.all(names.map(async (fileName) => ({ fileName, contents: await readFile(new URL(fileName, dir), 'utf8') })))
}

/** Şema imza uzantısını zorunlu tutar; imzayı entegratör ekler. Doğrulanan kopyaya boş bir uzantı konur. */
const withExtension = (xml: string) =>
  xml.replace(
    '<cbc:UBLVersionID>',
    '<ext:UBLExtensions xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"><ext:UBLExtension><ext:ExtensionContent><imza/></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions><cbc:UBLVersionID>'
  )

export const validateUblInvoice: ValidateXml = async (xml) => {
  const files = await (schemas ??= load())
  const result = await validateXML({
    xml: [{ fileName: 'belge.xml', contents: withExtension(xml) }],
    schema: files.filter((f) => f.fileName === ROOT),
    preload: files.filter((f) => f.fileName !== ROOT),
  })
  // İletide ad alanı adresleri okunmaz; yalnızca öğe adı kalır.
  return result.valid ? [] : result.errors.map((e) => e.message.replace(/\{[^}]*\}/g, '').replace(/^Schemas validity error : /, ''))
}
