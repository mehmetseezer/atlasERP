-- Serbest meslek makbuzu ve gider pusulası için gelir vergisi stopajı oranları (2009/14592 sayılı karar).
-- Yeni şirketler aynı değerleri seedFinanceDefaults ile alır. Stopaj vergisini önceden tanımlamış
-- şirkete dokunulmaz.
INSERT INTO base_taxes (id, company_id, type, name, rate_numerator, rate_denominator, scope, gib_code, exemption_code, withholding_code, valid_from, valid_to, replaced_by_id, is_active, version, created_at, updated_at)
SELECT c.id || '-gvs' || s.rate, c.id, 'income_withholding', s.name, CAST(s.rate AS INTEGER), 100, 'purchase', '0003', '', '', '2009-02-03', '', '', 1, 1, '2026-12-26T00:00:00.000Z', '2026-12-26T00:00:00.000Z'
FROM base_companies c
CROSS JOIN (SELECT '20' AS rate, 'Stopaj %20 (serbest meslek)' AS name UNION ALL SELECT '17' AS rate, 'Stopaj %17 (telif)' AS name UNION ALL SELECT '2' AS rate, 'Stopaj %2 (esnaf, hurda ve imalat)' AS name UNION ALL SELECT '5' AS rate, 'Stopaj %5 (esnaf, diğer mal)' AS name UNION ALL SELECT '10' AS rate, 'Stopaj %10 (esnaf, hizmet)' AS name) s
WHERE NOT EXISTS (SELECT 1 FROM base_taxes t WHERE t.company_id = c.id AND t.type = 'income_withholding');
