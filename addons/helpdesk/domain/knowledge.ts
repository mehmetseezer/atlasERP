/** Bilete uyan bilgi bankası makaleleri: konu ve açıklamadaki kelimeler makalede aranır. */

const STEM = 5
const COMMON = new Set(['için', 'olan', 'olarak', 'kadar', 'daha', 'gibi', 'sonra', 'önce', 'veya', 'ancak', 'merhaba', 'teşekkürler', 'lütfen', 'nasıl', 'neden', 'bizim', 'talep'])
/** Ekleri atmak yerine kelimenin başı karşılaştırılır: "yazıcının" ile "yazıcı" eşleşir. */
const stems = (text: string): Set<string> =>
  new Set((text.toLocaleLowerCase('tr').match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => !COMMON.has(w)).map((w) => w.slice(0, STEM)))

interface Article {
  readonly title: string
  readonly body: string
  readonly categoryId: string | null
}
export function rankArticles<A extends Article>(articles: readonly A[], ticket: { readonly text: string; readonly categoryId: string | null }, limit: number): A[] {
  const wanted = [...stems(ticket.text)]
  return articles
    .map((article) => {
      const [title, body] = [stems(article.title), stems(article.body)]
      const words = wanted.reduce((sum, w) => sum + (title.has(w) ? 3 : body.has(w) ? 1 : 0), 0)
      return { article, words, score: words + (ticket.categoryId && article.categoryId === ticket.categoryId ? 2 : 0) }
    })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score || (a.article.title < b.article.title ? -1 : 1))
    .slice(0, limit)
    .map((x) => x.article)
}
