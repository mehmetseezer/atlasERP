-- assets · Muhasebe hesap grubu serbest metin yerine seçim listesidir (ADR-0034). Varsayılan sınıflar kendi grubunu alır.
UPDATE assets_classes SET account_role_set = CASE
  WHEN is_intangible = 1 AND code IN ('YAZILIM', 'HAKLAR') THEN 'rights'
  WHEN is_intangible = 1 THEN 'other_intangible'
  WHEN code IN ('BINA', 'FABRIKA') THEN 'building'
  WHEN code = 'MAKINE' THEN 'machinery'
  WHEN code IN ('TASIT', 'KAMYONET') THEN 'vehicle'
  WHEN code IN ('BILGISAYAR', 'MOBILYA') THEN 'fixture'
  ELSE 'other_tangible'
END;
