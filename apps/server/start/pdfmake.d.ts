/** pdfmake'in kullanılan yüzeyi. @types/pdfmake tarayıcı tiplerini (lib dom) bütün depoya açtığı için kullanılmaz. */
declare module 'pdfmake' {
  interface FontFiles {
    readonly normal: string
    readonly bold: string
    readonly italics: string
    readonly bolditalics: string
  }
  const pdfmake: {
    setFonts(fonts: Readonly<Record<string, FontFiles>>): void
    setLocalAccessPolicy(allowed: (path: string) => boolean): void
    setUrlAccessPolicy(allowed: (url: string) => boolean): void
    createPdf(definition: object): { getBuffer(): Promise<Uint8Array> }
  }
  export default pdfmake
}
