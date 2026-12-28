# Atlas ERP — Claude çalışma notları

Kısa tutulur: her oturumda baştan okunur. Ayrıntı README.md ve docs/adr'dedir; gerekmedikçe açma.

## Harita

- `addons/<modül>/` iş modülleri; kalıp için `addons/contacts` referanstır
  (`domain/ application/ contracts/ infrastructure/ presentation/ registration/ tests/ module.json`).
- `core/` platform (L1–L4), `packages/` sdk·kernel·ui·cli·testing, `apps/server` composition root.
- Mimari kurallar: `tools/dependency-cruiser/rules.cjs`. Özet: addon'lar yalnız `@atlas/sdk` ve
  `@atlas/kernel` import eder; modüller arası yalnız `contracts/` üzerinden; float para yasak (`Money`/`Quantity`).
- Yeni modül/kayıt türü: `npm run atlas -- module:new` ve `make:entity` (README "Module builder").

- Dil (ADR-0064): metin Türkçe yazılır; TS'te `__('…')`, sabit tabloda `translated({…})`, saklanan metinde `sourceText('…')`; Edge'de ek
  işaret yok. Metin değişince `npm run i18n:sync`, boş çevirileri doldur, `npm run i18n:check`. `i18n/*.json` baştan okunmaz, `grep` ile bak.
- Ekrana yazılan sayı ve tarih kullanıcının biçimindedir (ADR-0065): `numberLocale()`, `amountText`, `decimalText`, `dateText`, `dateTimeText`; saklanan metinde kullanılmaz.

## Belgeler (bağlam bütçesi)

- Modül Kitapçığı Markdown olarak `docs/modules/src/NN-modul.md`; yalnızca ilgili modülün dosyasını oku.
  PDF'leri (`/mnt/project-files/*.pdf`) baştan sona okuma; `pdftotext` + `grep` ile ilgili bölümü çıkar.
- ADR'ler `docs/adr/NNNN-*.md`; önce `docs/adr/README.md` dizinine bak.
- `docs/design/**.png` ve `/mnt/project-files/screens/**` ekran görüntüleri: yalnızca görsel iş için
  ve tek tek aç. Görsel kontrol için ekran görüntüsünü `deviceScaleFactor: 1` ile al.

## Komutlar

- Tam doğrulama: `npm run verify` (lint, typecheck, arch:check, arch:verify, test). Uzundur;
  geliştirirken yalnızca ilgili adımı ve ilgili testleri çalıştır: `npx vitest run addons/<modül>`.
- Örnek veri: `npm run demo` (ADR-0069). Modülün komutu ya da akışı değişince `apps/server/demo/scenarios/<modül>.ts` de güncellenir;
  denetim: `npx vitest run apps/server/tests/demo.e2e.test.ts`.
- Çıktıyı kısalt: `npm test -- --reporter=dot`, `git log --oneline -20`, `git diff --stat`;
  büyük çıktıları `| tail -40` veya `| grep` ile süz.
- `package-lock.json`, `node_modules/`, `apps/server/public/assets/` okunmaz.

## Çalışma biçimi

- Her thread tek dilim/tek konu: bir PR birleşince thread kapatılır, sonraki dilim yeni thread'de başlar.
- Dil: kullanıcıyla Türkçe; kod ve tanımlayıcılar mevcut adlandırmaya uyar.
