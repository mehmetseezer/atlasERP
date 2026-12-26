import { describe, expect, it } from 'vitest'
import { rankArticles } from '../../domain/knowledge.ts'
import { surveyAnswer } from '../../domain/survey.ts'

describe('anket yanıtı', () => {
  it.each(['5', ' 5 ', '5/5', '5 puan', 'Puanım: 5', '5.', '\n\n5\n'])('"%s" puandır', (text) => {
    expect(surveyAnswer(text)).toEqual({ score: 5, comment: '' })
  })
  it.each(['', '6', '0', '55', '5 adet yazıcı hâlâ bozuk', 'Teşekkürler\n5', '3,5'])('"%s" puan değildir', (text) => {
    expect(surveyAnswer(text)).toBeNull()
  })
  it('yorumu alır, alıntılanan iletiyi almaz', () => {
    expect(surveyAnswer('4\nHızlıydı.\nTeşekkürler\n\nAcme Destek, 3 Mart 2026 tarihinde şunu yazdı:\n> 1 ile 5 arasında')).toEqual({ score: 4, comment: 'Hızlıydı.\nTeşekkürler' })
    expect(surveyAnswer('2\r\nGeç kaldınız\r\n> alıntı')).toEqual({ score: 2, comment: 'Geç kaldınız' })
  })
})

describe('makale önerisi', () => {
  const article = (title: string, body = '', categoryId: string | null = null) => ({ title, body, categoryId })
  const articles = [article('Fatura nasıl kesilir', 'Satış faturası'), article('Yazıcı kâğıt sıkışması', 'Kapağı açın'), article('Ağ ayarları', 'Yazıcıyı ağa tanıtma')]

  it('kelimenin ekine bakmadan başlığı metinden önce tutar', () => {
    expect(rankArticles(articles, { text: 'Yazıcının ağa bağlanması, tanıtma', categoryId: null }, 5).map((a) => a.title)).toEqual(['Yazıcı kâğıt sıkışması', 'Ağ ayarları'])
  })
  it('uymayan bilette öneri yoktur, aynı kategori yeterlidir', () => {
    expect(rankArticles(articles, { text: 'Merhaba, kargom nerede', categoryId: null }, 5)).toEqual([])
    expect(rankArticles([article('Kargo', '', 'k1')], { text: 'nerede', categoryId: 'k1' }, 5)).toHaveLength(1)
  })
})
