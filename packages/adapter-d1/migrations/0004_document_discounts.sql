-- Add multiple discount rows JSON column to quotes and bills
ALTER TABLE quotes
  ADD COLUMN discounts_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE bills
  ADD COLUMN discounts_json TEXT NOT NULL DEFAULT '[]';
