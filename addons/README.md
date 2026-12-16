# addons/

İş modülleri (base, contacts, product, sales, ...). Her modül `addons/<ad>/` altında
kendi `package.json` ve `module.json` dosyasıyla bir workspace paketidir.
Klasör yapısı ve import kuralları: Mimari Kitapçığı Bölüm 4.3–4.5.

Mimari kurallar (`npm run arch:check`):

- Addon'lar yalnızca `@atlas/sdk` ve `@atlas/kernel` paketlerini import eder; `core/`, `apps/`
  ve diğer `packages/*` asla.
- Başka bir modülden yalnızca `contracts/` import edilir ve bu yalnızca
  `infrastructure/adapters/` içinden yapılır.
- `domain/` yalnızca `@atlas/kernel` ve kendi `domain/` klasörünü import eder.
- `application/` `infrastructure/` ve `presentation/` klasörlerini import etmez.
