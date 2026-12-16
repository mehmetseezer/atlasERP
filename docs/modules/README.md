# Modül Kitapçığı

Yerleşik modüllerin (Bölüm 10–31) kapsamı, varlıkları, durum makineleri, iş kuralları, sözleşmeleri, izinleri ve kabul kriterleri. Mimari Kitapçık v2.1'in alt dokümanıdır. Kaynak Markdown dosyaları `src/` altındadır; PDF proje dosyalarında yayımlanır.

## PDF üretimi

```sh
cd docs/modules
pandoc src/*.md -f markdown -t html5 --standalone --toc --toc-depth=1 --number-sections \
  --metadata pagetitle="Atlas ERP · Modül Kitapçığı" --css style.css \
  --include-before-body=cover.html --resource-path=src -o out/kitap.html
# out/ altına style.css, src/deps.svg ve fonts/ (Source Sans 3, Source Code Pro woff2) kopyalanır
node print.mjs   # Playwright Chromium ile A4 PDF
```
