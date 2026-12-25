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
| base | 6 | 6 | — |
| contacts | 6 | 6 | — |
| product | 6 | 6 | — |
| stock | 8 | 7 | #8 dönem kilidi v1.1 |
| sales | 8 | 8 | — |
| assets | 6 | 5 | #3 kıst amortisman v1.1 |
| hr | 6 | 5 | #5 zimmet v1.1 |
| project | 5 | 3 | #3 hakediş, #4 satış siparişinden proje v1.1 |
| helpdesk | 5 | 4 | #5 proje zaman kaydı v1.1 |
