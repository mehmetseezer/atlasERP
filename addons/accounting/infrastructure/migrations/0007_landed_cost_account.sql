-- İthalat masrafının hazır kuralı 159'daydı. 159 cari ister, dağıtım fişinin carisi yoktur; fiş hiç kesilemiyordu (ADR-0051).
-- Kural yalnızca hâlâ cari isteyen 159'daysa ve 157 kayıt alabiliyorsa taşınır; şirketin kendi seçtiği hesap değişmez.
UPDATE accounting_mapping_rules
SET account_id = (SELECT t.id FROM accounting_accounts t WHERE t.company_id = accounting_mapping_rules.company_id AND t.code = '157'),
    version = version + 1
WHERE account_role = 'stock_landed_cost'
  AND EXISTS (SELECT 1 FROM accounting_accounts a WHERE a.id = accounting_mapping_rules.account_id AND a.code = '159' AND a.requires_partner = 1)
  AND EXISTS (SELECT 1 FROM accounting_accounts t WHERE t.company_id = accounting_mapping_rules.company_id AND t.code = '157' AND t.is_postable = 1 AND t.is_active = 1 AND t.requires_partner = 0);
