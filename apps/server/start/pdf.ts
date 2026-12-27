/**
 * PDF üretici (L5 composition root, ADR-0041). Core yalnızca PdfRenderer portunu bilir; pdfmake bağımlılığı burada kalır.
 * Yazı tipi paketle gelen Roboto'dur (Türkçe harfler ve ₺ dahil); belge içeriği dışarıdan dosya ya da adres yükleyemez.
 */
import { __ } from '@atlas/kernel'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import pdfmake from 'pdfmake'
import type { PdfRenderer } from '@atlas/core-services'
import type { PrintDocument } from '@atlas/sdk'

/** pdfmake belge düğümü */
type Node = Readonly<Record<string, unknown>>

const LINE = '#d1d1d1'
const MUTED = '#616161'
const PAGE_WIDTH = 515

const grid = {
  hLineWidth: () => 0.5,
  vLineWidth: () => 0,
  hLineColor: () => LINE,
  paddingLeft: (i: number) => (i === 0 ? 0 : 5),
  paddingRight: (i: number, node: { table: { widths: readonly unknown[] } }) => (i === node.table.widths.length - 1 ? 0 : 5),
  paddingTop: () => 4,
  paddingBottom: () => 4,
}

const present = (lines: readonly string[]) => lines.filter((l) => l.trim() !== '').join('\n')

function linesTable({ columns, rows }: PrintDocument['table']): Node {
  const span = (text: string, style: Node): Node[] => [{ text, colSpan: columns.length, ...style }, ...columns.slice(1).map(() => ({}))]
  return {
    layout: grid,
    margin: [0, 14, 0, 0],
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: columns.map((c) => (c.fill ? '*' : 'auto')),
      body: [
        columns.map((c) => ({ text: c.label, bold: true, alignment: c.align ?? 'left', fillColor: '#f5f5f5' })),
        ...rows.map((r): Node[] => {
          if (r.kind === 'section') return span(r.cells[0] ?? '', { bold: true })
          if (r.kind === 'note') return span(r.cells[0] ?? '', { italics: true, color: MUTED })
          return columns.map((c, i) => ({ text: r.cells[i] ?? '', alignment: c.align ?? 'left', noWrap: c.align === 'right' }))
        }),
      ],
    },
  }
}

export function pdfDefinition(d: PrintDocument): Node & { readonly content: readonly Node[] } {
  const { logo } = d.issuer
  const content: Node[] = [
    {
      columns: [
        {
          width: '*',
          stack: [
            ...(logo ? [{ image: `data:${logo.mime};base64,${Buffer.from(logo.data).toString('base64')}`, fit: [160, 50], margin: [0, 0, 0, 6] }] : []),
            { text: d.issuer.name, bold: true, fontSize: 12 },
            { text: present(d.issuer.lines), color: MUTED, margin: [0, 2, 0, 0] },
          ],
        },
        {
          width: 210,
          stack: [
            { text: d.title, bold: true, fontSize: 15, alignment: 'right' },
            { text: d.number, alignment: 'right', margin: [0, 2, 0, 6] },
            ...(d.qr ? [{ qr: d.qr, fit: 80, alignment: 'right' }] : []),
          ],
        },
      ],
      columnGap: 16,
    },
    { canvas: [{ type: 'line', x1: 0, y1: 0, x2: PAGE_WIDTH, y2: 0, lineWidth: 0.5, lineColor: LINE }], margin: [0, 10, 0, 10] },
    {
      columnGap: 16,
      columns: [
        ...(d.parties ?? []).map((p) => ({
          width: '*',
          stack: [{ text: p.title, color: MUTED }, { text: p.name, bold: true }, { text: present(p.lines) }],
        })),
        {
          width: d.parties?.length ? 210 : '*',
          layout: 'noBorders',
          table: {
            widths: ['auto', '*'],
            body: d.facts?.length ? d.facts.map((f) => [{ text: f.label, color: MUTED }, { text: f.value, alignment: 'right' }]) : [[{ text: '' }, { text: '' }]],
          },
        },
      ],
    },
    linesTable(d.table),
  ]
  if (d.totals?.length)
    content.push({
      unbreakable: true,
      margin: [0, 10, 0, 0],
      columns: [
        { width: '*', text: '' },
        {
          width: 230,
          layout: 'noBorders',
          table: {
            widths: ['*', 'auto'],
            body: d.totals.map((t) => [
              { text: t.label, bold: !!t.strong },
              { text: t.value, alignment: 'right', bold: !!t.strong, noWrap: true },
            ]),
          },
        },
      ],
    })
  for (const n of d.notes ?? []) content.push({ margin: [0, 12, 0, 0], stack: [{ text: n.title, bold: true }, { text: n.text }] })
  return {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 50],
    defaultStyle: { font: __('Roboto'), fontSize: 9, lineHeight: 1.15 },
    info: { title: `${d.title} ${d.number}`, creator: 'Atlas ERP' },
    content,
    footer: (page: number, pages: number) => ({
      margin: [40, 12, 40, 0],
      columns: [
        { width: '*', text: d.footer ?? '', color: MUTED, fontSize: 8 },
        { width: 'auto', text: `${page} / ${pages}`, color: MUTED, fontSize: 8 },
      ],
    }),
  }
}

export class PdfmakeRenderer implements PdfRenderer {
  constructor() {
    const dir = join(dirname(createRequire(import.meta.url).resolve('pdfmake/package.json')), 'fonts', __('Roboto'))
    pdfmake.setFonts({
      Roboto: {
        normal: join(dir, 'Roboto-Regular.ttf'),
        bold: join(dir, 'Roboto-Medium.ttf'),
        italics: join(dir, 'Roboto-Italic.ttf'),
        bolditalics: join(dir, 'Roboto-MediumItalic.ttf'),
      },
    })
    // Yalnızca yukarıdaki yazı tipleri okunur; belge verisinden dosya yolu ya da adres açılmaz.
    pdfmake.setLocalAccessPolicy((path) => path.startsWith(dir))
    pdfmake.setUrlAccessPolicy(() => false)
  }

  async render(document: PrintDocument): Promise<Uint8Array> {
    return pdfmake.createPdf(pdfDefinition(document)).getBuffer()
  }
}
