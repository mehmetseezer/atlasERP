-- 0006'dan önce kurulmuş şirketlere varsayılan KDV oranlarını ve ödeme koşullarını yükler.
-- Yeni şirketler bu verileri şirket oluşturulurken alır (seedFinanceDefaults); bu dosya yalnızca
-- mevcut şirketler içindir ve aynı değerleri kullanır. Kimlikler şirket kimliğinden türetilir.

INSERT INTO base_taxes (id, company_id, type, name, rate_numerator, rate_denominator, scope, gib_code, exemption_code, withholding_code, valid_from, valid_to, replaced_by_id, is_active, version, created_at, updated_at)
SELECT c.id || '-vat20', c.id, 'vat', 'KDV %20', 20, 100, 'both', '0015', '', '', '2023-07-10', '', '', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;

INSERT INTO base_taxes (id, company_id, type, name, rate_numerator, rate_denominator, scope, gib_code, exemption_code, withholding_code, valid_from, valid_to, replaced_by_id, is_active, version, created_at, updated_at)
SELECT c.id || '-vat10', c.id, 'vat', 'KDV %10', 10, 100, 'both', '0015', '', '', '2023-07-10', '', '', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;

INSERT INTO base_taxes (id, company_id, type, name, rate_numerator, rate_denominator, scope, gib_code, exemption_code, withholding_code, valid_from, valid_to, replaced_by_id, is_active, version, created_at, updated_at)
SELECT c.id || '-vat1', c.id, 'vat', 'KDV %1', 1, 100, 'both', '0015', '', '', '2008-01-01', '', '', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;

INSERT INTO base_taxes (id, company_id, type, name, rate_numerator, rate_denominator, scope, gib_code, exemption_code, withholding_code, valid_from, valid_to, replaced_by_id, is_active, version, created_at, updated_at)
SELECT c.id || '-vat0', c.id, 'vat', 'KDV %0', 0, 100, 'both', '0015', '', '', '2008-01-01', '', '', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;

INSERT INTO base_taxes (id, company_id, type, name, rate_numerator, rate_denominator, scope, gib_code, exemption_code, withholding_code, valid_from, valid_to, replaced_by_id, is_active, version, created_at, updated_at)
SELECT c.id || '-vat18', c.id, 'vat', 'KDV %18', 18, 100, 'both', '0015', '', '', '2008-01-01', '2023-07-09', c.id || '-vat20', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;

INSERT INTO base_taxes (id, company_id, type, name, rate_numerator, rate_denominator, scope, gib_code, exemption_code, withholding_code, valid_from, valid_to, replaced_by_id, is_active, version, created_at, updated_at)
SELECT c.id || '-vat8', c.id, 'vat', 'KDV %8', 8, 100, 'both', '0015', '', '', '2008-01-01', '2023-07-09', c.id || '-vat10', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;

INSERT INTO base_payment_terms (id, company_id, name, is_active, version, created_at, updated_at)
SELECT c.id || '-cash', c.id, 'Peşin', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;
INSERT INTO base_payment_term_lines (id, term_id, sequence, percent, days, day_of_month)
SELECT c.id || '-cash-1', c.id || '-cash', 1, 10000, 0, 0 FROM base_companies c;

INSERT INTO base_payment_terms (id, company_id, name, is_active, version, created_at, updated_at)
SELECT c.id || '-net15', c.id, '15 gün', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;
INSERT INTO base_payment_term_lines (id, term_id, sequence, percent, days, day_of_month)
SELECT c.id || '-net15-1', c.id || '-net15', 1, 10000, 15, 0 FROM base_companies c;

INSERT INTO base_payment_terms (id, company_id, name, is_active, version, created_at, updated_at)
SELECT c.id || '-net30', c.id, '30 gün', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;
INSERT INTO base_payment_term_lines (id, term_id, sequence, percent, days, day_of_month)
SELECT c.id || '-net30-1', c.id || '-net30', 1, 10000, 30, 0 FROM base_companies c;

INSERT INTO base_payment_terms (id, company_id, name, is_active, version, created_at, updated_at)
SELECT c.id || '-net60', c.id, '60 gün', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;
INSERT INTO base_payment_term_lines (id, term_id, sequence, percent, days, day_of_month)
SELECT c.id || '-net60-1', c.id || '-net60', 1, 10000, 60, 0 FROM base_companies c;

INSERT INTO base_payment_terms (id, company_id, name, is_active, version, created_at, updated_at)
SELECT c.id || '-half30', c.id, '%50 peşin, %50 30 gün', 1, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z' FROM base_companies c;
INSERT INTO base_payment_term_lines (id, term_id, sequence, percent, days, day_of_month)
SELECT c.id || '-half30-1', c.id || '-half30', 1, 5000, 0, 0 FROM base_companies c;
INSERT INTO base_payment_term_lines (id, term_id, sequence, percent, days, day_of_month)
SELECT c.id || '-half30-2', c.id || '-half30', 2, 5000, 30, 0 FROM base_companies c;
