# Kabul kriteri eşlemesi

`matrix.json`, Modül Kitapçığı'ndaki her "Kabul kriterleri" maddesini onu kanıtlayan teste bağlar.
`apps/server/tests/acceptance-matrix.test.ts` üç şeyi denetler:

- kitapçık kaynağındaki (`docs/modules/src/*.md`) madde numaralarıyla eşlemedeki numaralar aynıdır,
- her madde ya bir teste bağlıdır ya da `pending` ile bekleme nedenini yazar,
- bağlanan test dosyasında verilen test adı parçası gerçekten vardır.

Yeni modül eklerken `matrix.json`'a modülün bölümünü ekleyin; test adı değişince eşlemeyi güncelleyin.

## Durum (2026-12-19)

| Modül | Madde | Testle kanıtlı | Bekleyen |
| --- | --- | --- | --- |
| base | 6 | 5 + #5 kısmen | #5 vekâlet ("vekâleten" onay) |
| contacts | 6 | 4 | #4 birleştirme, #6 KVKK anonimleştirme |
| product | 6 | 5 | #5 stok hareketi sonrası tür kilidi (stock modülüyle) |
| sales | 8 | 8 | — |
