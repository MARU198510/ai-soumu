-- 軽減税率（8%）
ALTER TABLE "Product" ADD COLUMN "taxRate" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "PurchaseLine" ADD COLUMN "taxRate" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "JournalLine" ADD COLUMN "taxRate" INTEGER;
ALTER TABLE "BankRule" ADD COLUMN "taxRate" INTEGER NOT NULL DEFAULT 10;

-- 決算書に必要な勘定科目を既存の会社にも追加
INSERT INTO "Account" ("id", "companyId", "code", "name", "type")
SELECT 'acc' || a.code || '_' || c."id", c."id", a.code, a.name, a.type::"AccountType"
FROM "Company" c CROSS JOIN (VALUES
  ('161', '有形固定資産', 'ASSET'),
  ('171', '敷金・保証金', 'ASSET'),
  ('251', '短期借入金', 'LIABILITY'),
  ('261', '長期借入金', 'LIABILITY'),
  ('695', '減価償却費', 'EXPENSE'),
  ('711', '支払利息', 'EXPENSE')
) AS a(code, name, type)
ON CONFLICT DO NOTHING;
