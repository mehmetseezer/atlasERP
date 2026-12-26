# UBL-TR şemaları

`xsd/`: GİB'in UBL-TR 1.2.1 paketindeki `xsdrt` şemaları (kaynak: ebelge.gib.gov.tr, "UBL-TR1.2.1_Paketi"). İçerik
değiştirilmemiştir; yalnızca `UBL-Invoice-2.1.xsd` ve
`UBL-DespatchAdvice-2.1.xsd` içindeki `../common/` yolları, dosyalar tek klasörde olduğu için
kaldırılmıştır. GİB yeni paket yayımlayınca dosyaları aynı adlarla değiştirin.

`validator.ts` göndermeden önce her belgeyi bu şemayla doğrular. GİB şematronu (`UBL-TR_Main_Schematron`) XSLT 2.0
ister ve bu sürümde çalıştırılmaz; içerik kuralları `domain/ubl.ts` ve `domain/despatch.ts`
içinde denetlenir, tam denetim entegratördedir.
